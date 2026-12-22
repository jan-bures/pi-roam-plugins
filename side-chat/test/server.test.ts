// Side chats on a real server with a real session worker: who may, what the main chat keeps, a restart, a delete.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type PagePerson,
	person,
	owner as serverOwner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SideChats } from "../plugin/contract.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));

let t: TestServer;
let owner: PagePerson;
let workspace: WorkspaceId;
let session: SessionId;
let main: ConversationKey;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await serverOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(
		t,
		{ workspace: pi, by: owner, script: ["The codeword is heron.", callAnswer("bash", { command: "ls" }), "Heron."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	workspace = await t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "Work", input: { model }, by },
			ctx,
		);
		return made.workspace;
	}, context);
	session = sessionOf(workspace);
	main = await as(owner, async (ctx) => {
		const agent = await agentOf(ctx);
		const key = (await until(agent.main, (found) => found !== null, within("the main chat", ctx)))!;
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: key }), "send")!;
		await feed.submit({ parts: ["Remember it."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		return key;
	});
	await answers(main, "heron");
});
afterEach(() => t?.close(context));

async function as<T>(who: PagePerson, work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(work, context);
}

async function agentOf(ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	return ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
}

async function entriesOf(conversation: ConversationKey): Promise<string> {
	return as(owner, async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
		return JSON.stringify((await feed.entries({ limit: 100 }, ctx)).items);
	});
}

/** Waits until `conversation` rests, having said `words`. */
async function answers(conversation: ConversationKey, words: string): Promise<void> {
	await as(owner, async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
		await until(
			feed.view,
			(view) => {
				const shown = view as { entries?: unknown; docs: Record<string, { run?: unknown } | undefined> } | null;
				return shown?.docs["pi.live"]?.run === undefined && JSON.stringify(shown?.entries ?? "").includes(words);
			},
			within(`"${words}"`, ctx),
		);
	});
}

const open = (who: PagePerson, asked: string, from = main) =>
	as(who, async (ctx) =>
		withTicks(await ctx.get(SideChats, { session }), "send")!.open(
			{ from, parts: [asked], requestId: uuidv7() },
			ctx,
		),
	);

const listed = (who: PagePerson) =>
	as(who, async (ctx) =>
		until(withTicks(await ctx.get(SideChats, { session }), "read")!.chats, () => true, within("the list", ctx)),
	);

it("answers beside the main chat, which keeps its entries, its subagents list and its settings", async () => {
	const before = await entriesOf(main);
	const { conversation } = await open(owner, "What was the codeword?\nAnd why?");
	await answers(conversation, "Heron.");
	const side = await entriesOf(conversation);
	assert.match(side, /The codeword is heron/);
	assert.match(side, /not available in a side chat/);
	assert.equal(await entriesOf(main), before);
	await as(owner, async (ctx) => {
		const agent = await agentOf(ctx);
		assert.equal(await until(agent.main, (key) => key !== null, ctx), main);
		assert.deepEqual((await until(agent.subagents, () => true, ctx)).rows, []);
		assert.deepEqual(
			(await until(agent.conversations, () => true, ctx)).rows.map((row) => row.conversation),
			[main],
		);
	});
	const second = await open(owner, "Another one");
	const chats = await listed(owner);
	assert.deepEqual(
		chats.map(({ title }) => title),
		["Another one", "What was the codeword?"],
	);

	// Kept over a server restart; deleted, one leaves the list and the other stays.
	await answers(second.conversation, "Heron.");
	t = await t.restart(context);
	assert.deepEqual(await listed(owner), chats);
	await as(owner, async (ctx) =>
		withTicks(await ctx.get(SideChats, { session }), "send")!.remove({ conversation: second.conversation }, ctx),
	);
	assert.deepEqual(
		(await listed(owner)).map((chat) => chat.conversation),
		[conversation],
	);
	assert.equal(await entriesOf(main), before);
	assert.deepEqual(t.errors, []);
});

it("lets readers read, writers write, and nobody else in; deletes only side chats", async () => {
	const viewer = await person(t, { name: "Vera", in: [workspace], role: "viewer" }, context);
	const writer = await person(t, { name: "Paul", in: [workspace], role: "participant" }, context);
	const stranger = await person(t, { name: "Eve" }, context);
	const { conversation } = await open(writer, "May I?");
	assert.deepEqual(
		(await listed(viewer)).map((chat) => chat.conversation),
		[conversation],
	);
	await as(viewer, async (ctx) => {
		assert.equal(withTicks(await ctx.get(SideChats, { session }), "send"), undefined);
	});
	await assert.rejects(as(stranger, async (ctx) => ctx.get(SideChats, { session })));
	const remove = (key: ConversationKey) =>
		as(owner, async (ctx) =>
			withTicks(await ctx.get(SideChats, { session }), "send")!.remove({ conversation: key }, ctx),
		);
	await assert.rejects(remove(main), /no side chat/);
	await assert.rejects(open(owner, "?", "999" as ConversationKey), /no conversation 999/);
	await assert.rejects(open(owner, "   "));
	assert.equal((await listed(owner)).length, 1, "a refused question leaves no side chat");
});
