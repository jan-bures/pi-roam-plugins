// On a real server with a session's worker: the setting reaches the run settings, and a long conversation is
// summarized once it passes the size, not before.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PiRoamPrincipal,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { CompactionSettings } from "../plugin/contract.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let owner: PagePerson;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const compactions = async () => {
	const { durable } = await h.harness(context);
	const page = await durable.commit(
		(tx) => tx.scanEntries({ conversationId: 1 as never, order: "descending" }, 200),
		context,
	);
	return page.items.filter(({ kind }) => kind === "pi.compaction").length;
};

it("summarizes a conversation once it passes the chosen size", async () => {
	// The test's model has a context of 128,000 tokens: Pi alone would start at about 79,000.
	await choose(owner, 50_000);
	await overrides((all) => all.length > 0);
	// About 15,000 tokens each.
	const long = "word ".repeat(12_000);
	h.respond(Array.from({ length: 12 }, () => fauxAssistantMessage([fauxText("Noted.")])));
	for (const turn of [1, 2, 3]) await h.ask(`${turn} ${long}`, context);
	assert.equal(await compactions(), 0, "45,000 tokens: not yet");
	for (const turn of [4, 5]) await h.ask(`${turn} ${long}`, context);
	const from = Date.now();
	while ((await compactions()) === 0 && Date.now() - from < 20_000) {
		await h.ask("And now?", context);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	assert.equal(await compactions(), 1);
});

it("leaves it to Pi when asked, and follows a change at once", async () => {
	await choose(owner, 50_000);
	await overrides((all) => all.length > 0);
	await choose(owner, 0);
	await overrides((all) => all.length === 0);
});

it("lets only an admin change it", async () => {
	const eve = await person(t, { name: "Eve" }, context);
	await assert.rejects(choose(eve, 100_000));
});

/** Waits until the run settings' overrides are as `holds` wants them. */
async function overrides(holds: (all: string[]) => boolean): Promise<void> {
	const settings = await h.host.registry(HarnessSettings, context);
	await until(
		settings,
		(now) => holds(Object.keys(now?.compaction?.modelOverrides ?? {})),
		within("the run settings", context),
	);
}

async function choose(who: PagePerson, after: number): Promise<void> {
	const { thing, pi } = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: CompactionSettings.name as KindName });
		const thing = await until(one.thing, (id) => id !== "", within("the setting", ctx));
		return { thing, pi: await (await ctx.get(Things, {})).pi({}, ctx) };
	}, context);
	await (await t.client(who, context)).root(async (ctx: Ctx<PiRoamPrincipal>) => {
		const held = await ctx.get(CompactionSettings.contract, { workspace: pi, thing: thing as never });
		const edit = withTicks(held, "edit");
		if (edit === undefined) throw new Error("no edit");
		await edit.setAfter({ after }, ctx);
	}, context);
}
