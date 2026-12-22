// A side chat with a scripted model: what it knows, what it may call, and that the main conversation notices nothing.
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	owner,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type EntryRecord,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	LiveDoc,
	type Message,
} from "@earendil-works/pi-roam/v1/worker";
import { forkSideChat, SideChatsDoc } from "../plugin/fork.ts";
import { OWNERS_LOOKUPS, READING_TOOLS } from "../plugin/reading-tools.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));
const MAIN = String(ROOT_CONVERSATION) as ConversationKey;
const BUILT_IN = [
	"agent-to-agent",
	"canvas",
	"context",
	"docs",
	"environments",
	"html-widgets",
	"markdown-documents",
	"model-tools",
	"ports",
	"prompt",
	"subagents",
	"terminals",
	"tools",
	"vcs",
].map((name) => builtInPlugin(name));
type Request = { readonly messages: readonly Message[]; readonly tools?: readonly { readonly name: string }[] };

let t: TestServer;
let h: TestHarness;
let folder: string;

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "side-chat-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const machine = await t.host.root(async (ctx) => {
		const device = await ctx.get(OneThing, { kind: ThisDevice.name });
		return until(device.thing, (id) => id !== "", within("this device", ctx));
	}, context);
	h = await testHarness(
		t,
		{ plugins: [ROOT, ...BUILT_IN], location: { machine: machine as never, folder: ids.folder(folder) } as never },
		context,
	);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});

const text = (said: string) => fauxAssistantMessage([fauxText(said)]);
const calls = (...made: ReturnType<typeof fauxToolCall>[]) => fauxAssistantMessage(made, { stopReason: "toolUse" });

/** A model answer the test holds back: `asked` resolves with the request, `answer` lets it go. */
function held(said: string) {
	const asked = Promise.withResolvers<Request>();
	const gate = Promise.withResolvers<void>();
	return {
		asked: asked.promise,
		answer: gate.resolve,
		step: async (request: unknown) => {
			asked.resolve(structuredClone(request) as Request);
			await gate.promise;
			return text(said);
		},
	};
}

async function submit(conversation: ConversationKey | undefined, said: string) {
	const person = await owner(t, context);
	const harness = await h.harness(context);
	const author = { kind: "person", person: person.person, name: person.name } as const;
	const id = await harness.submit(conversation, { text: said, requestId: uuidv7(), author }, context);
	return (await harness.durable.submission(id, context))!;
}

async function fork(): Promise<ConversationKey> {
	return (await h.harness(context)).durable.commit((tx) => forkSideChat(tx, MAIN, "A question"), context);
}

async function entries(conversation: ConversationKey): Promise<readonly EntryRecord[]> {
	const found = await (await h.harness(context)).durable.conversation(conversationId(conversation), context);
	return (await found!.entries({ order: "ascending" }, 200, undefined, context)).items;
}

const said = (messages: readonly Message[]) => JSON.stringify(messages);

it("answers from the main chat's context while the main agent works, and refuses tools that act", async () => {
	await writeFile(join(folder, "notes.txt"), "the notes say 42");
	h.respond([text("The codeword is heron.")]);
	await h.ask("Remember the codeword.", context);

	const working = held("Main is done.");
	let side: Request | undefined;
	let after: Request | undefined;
	h.respond([
		calls(fauxToolCall("codemode", { code: "return 'step one finished';" })),
		working.step,
		(request) => {
			side = structuredClone(request) as unknown as Request;
			return calls(
				fauxToolCall("read", { path: "notes.txt" }),
				fauxToolCall("bash", { command: "touch from-bash" }),
				fauxToolCall("write", { path: "from-write", content: "x" }),
				fauxToolCall("codemode", {
					code:
						'const tried = []; for (const [name, args] of [["pi__subagents__tools__spawn", { name: "x", task: "y" }], ' +
						'["bash", { command: "touch from-script" }], ["pi__things__workspace__ask", { question: "?" }]]) ' +
						"{ try { await tools[name](args); tried.push(name + ' ran'); } catch (error) { tried.push(String(error)); } } " +
						"return [tried, typeof (await tools.pi__docs__tools__list({}))];",
				}),
			);
		},
		(request) => {
			after = structuredClone(request) as unknown as Request;
			return text("It is heron.");
		},
	]);
	const run = await submit(undefined, "Now do the long work.");
	const main = await working.asked;
	const before = await entries(MAIN);

	const chat = await fork();
	const question = await submit(chat, "What was the codeword?");
	assert.equal((await question.wait(context)).status, "done");

	// The request starts with everything the main agent's newest one had, and offers the same tools: the prompt cache.
	assert.deepEqual(side!.messages.slice(0, main.messages.length), main.messages);
	assert.deepEqual(side!.tools, main.tools);
	assert.match(said(side!.messages), /heron/);
	assert.match(said(side!.messages), /step one finished/, "this turn's finished steps too");
	assert.match(said(side!.messages.slice(main.messages.length)), /This is a side chat/);

	const results = after!.messages.filter((message) => message.role === "toolResult").slice(-4);
	assert.match(said([results[0]!]), /the notes say 42/);
	for (const refused of [results[1]!, results[2]!]) assert.match(said([refused]), /not available in a side chat/);
	const script = said([{ ...results[3]!, details: undefined } as Message]);
	assert.equal(script.match(/not available in a side chat/g)?.length, 3, script);
	assert.match(script, /object/, "a look-up answers");
	assert.doesNotMatch(script, / ran/);
	assert.deepEqual(await readdir(folder), ["notes.txt"], "nothing was written or run");

	// The main conversation: the same entries, its run still the same one, then its own answer and nothing else.
	assert.deepEqual(await entries(MAIN), before);
	const { durable } = await h.harness(context);
	assert.notEqual((await durable.snapshot(LiveDoc, conversationId(MAIN), context))?.run, undefined);
	working.answer();
	assert.equal((await run.wait(context)).status, "done");
	const end = await entries(MAIN);
	assert.deepEqual(end.slice(0, before.length), before);
	assert.equal(end.length, before.length + 1);
	assert.match(JSON.stringify(end.at(-1)), /Main is done/);
	// The fixture's worker lacks the mentions plugin some built-ins contribute to.
	assert.deepEqual(
		h.errors.filter(({ kind }) => kind !== "registry_undeclared"),
		[],
	);
});

it("starts before a tool call that still runs, and the main agent's tools stay its own", async () => {
	let side: Request | undefined;
	h.respond([
		calls(fauxToolCall("bash", { command: "while [ ! -e go ]; do sleep 0.05; done; echo finished" })),
		(request) => {
			side = structuredClone(request) as unknown as Request;
			return text("Still at it.");
		},
		text("Main is done."),
	]);
	const run = await submit(undefined, "Wait for the file.");
	const { durable } = await h.harness(context);
	const giveUp = Date.now() + 20_000;
	for (;;) {
		assert.ok(Date.now() < giveUp, "the command runs");
		const live = await durable.snapshot(LiveDoc, conversationId(MAIN), context);
		if (live?.tools?.some(({ status }) => status === "running")) break;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	const chat = await fork();
	await (await submit(chat, "What are you doing?")).wait(context);
	assert.match(said(side!.messages), /Wait for the file/);
	assert.equal(
		side!.messages.some((message) => message.role === "assistant" || message.role === "toolResult"),
		false,
		"no call without its result",
	);
	await writeFile(join(folder, "go"), "");
	assert.equal((await run.wait(context)).status, "done");
	assert.match(h.results().at(-1)!.text, /finished/);
});

it("starts empty beside an empty chat, and keeps its list over a restart", async () => {
	const chat = await fork();
	h.respond([text("Hello.")]);
	assert.equal((await (await submit(chat, "Hi")).wait(context)).status, "done");
	assert.deepEqual(await entries(MAIN), []);
	await h.restart(context);
	const { durable } = await h.harness(context);
	assert.deepEqual(
		(await durable.snapshot(SideChatsDoc, context))?.chats.map(({ conversation, from }) => [conversation, from]),
		[[chat, MAIN]],
	);
	h.respond([calls(fauxToolCall("bash", { command: "touch late" })), text("No.")]);
	await (await submit(chat, "Run it")).wait(context);
	assert.deepEqual(await readdir(folder), [], "still refused after a restart");
});

it("lists only tools that exist", async () => {
	h.respond([calls(fauxToolCall("codemode", { code: "return Object.keys(tools);" })), text("ok")]);
	await h.ask("Which?", context);
	const { durable } = await h.harness(context);
	const root = (await durable.conversation(conversationId(MAIN), context))!;
	const agent = await root.agent(context);
	const known = new Set([...agent.tools, ...agent.callable].map(({ name }) => name));
	assert.deepEqual(
		// The owner's web server is on his Pi, not on the test's.
		[...READING_TOOLS].filter((name) => !known.has(name) && !OWNERS_LOOKUPS.includes(name)),
		// Given only where a model for pictures or classifying is offered.
		["pi__model_tools__tools__models"],
	);
});
