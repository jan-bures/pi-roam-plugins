// The whole way on a real server: real model providers with fake sign-ins, a fake network, an agent asking.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { Things } from "@earendil-works/pi-roam/v1/server";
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
import {
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	ROOT_CONVERSATION_ID,
	UsageDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { type PlanLimits, SessionUsage, Usage } from "../plugin/contract.ts";
import {
	ACCOUNT,
	CLAUDE_TOKEN,
	CLAUDE_URL,
	CODEX_TOKEN,
	CODEX_URL,
	claudeAnswer,
	codexAnswer,
	fakeProviders,
	GO_KEY,
	GO_URL,
	goAnswer,
	SECRETS,
} from "./fakes.ts";
import { signIn } from "./pi.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));

let t: TestServer;
let h: TestHarness | undefined;
let owner: PagePerson;
let fake: ReturnType<typeof fakeProviders>;

beforeEach(async () => {
	fake = fakeProviders({ [CLAUDE_URL]: claudeAnswer(), [CODEX_URL]: codexAnswer(), [GO_URL]: goAnswer() });
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		h = undefined;
		await t?.close(context);
		fake.restore();
	}
});

it("asks nothing until the owner turns reading on, then reads every plan, and forgets when it goes off", async () => {
	await signIn(t, owner, "anthropic", "Claude Max", context);
	await signIn(t, owner, "openai-codex", "Codex", context);
	await signIn(t, owner, "opencode-go", "Go", context);
	await signIn(t, owner, "xai", "Grok", context);
	await as(owner, async (ctx) => {
		const usage = await ctx.get(Usage, {});
		await usage.refresh({}, ctx);
		assert.deepEqual([usage.on.value, usage.plans.value], [false, []]);
		assert.equal(fake.asked.length, 0, "off: nothing is asked");

		await usage.setOn({ on: true }, ctx);
		const plans = await until(usage.plans, (now) => now.length === 4, within("the plans", ctx));
		const by = (plan: string) => plans.find((one) => one.plan === plan) as PlanLimits;
		assert.deepEqual(
			by("Claude").windows.map(({ usedPercent }) => usedPercent),
			[41, 88.4, 97],
		);
		assert.equal(by("Claude").name, "Claude Max");
		assert.equal(by("Codex").windows.length, 2);
		assert.equal(by("OpenCode Go").windows.length, 3);
		assert.deepEqual([by("Grok").problem, by("Grok").windows], ["unsupported", []]);

		// Each token to its own provider, once.
		const sent = Object.fromEntries(fake.asked.map(({ url, headers }) => [url, headers]));
		assert.equal(fake.asked.length, 3);
		assert.equal(sent[CLAUDE_URL]!.get("authorization"), `Bearer ${CLAUDE_TOKEN}`);
		assert.equal(sent[CODEX_URL]!.get("authorization"), `Bearer ${CODEX_TOKEN}`);
		assert.equal(sent[CODEX_URL]!.get("chatgpt-account-id"), ACCOUNT);
		assert.equal(sent[GO_URL]!.get("authorization"), `Bearer ${GO_KEY}`);
		for (const secret of SECRETS) assert.ok(!JSON.stringify(plans).includes(secret));

		await usage.setOn({ on: false }, ctx);
		await until(usage.plans, (now) => now.length === 0, within("forgotten", ctx));
		await usage.refresh({}, ctx);
		assert.equal(fake.asked.length, 3);
	});
	assert.deepEqual(await filesHolding(t.dataDir, SECRETS), []);
});

it("never sends a token of a provider that has an address of its own", async () => {
	const provider = await signIn(t, owner, "anthropic", "Proxy", context);
	const Kind = builtInKindOf("anthropic")!;
	await as(owner, async (ctx) => {
		const pi = await t.host.root(async (root) => (await root.get(Things, {})).pi({}, root), context);
		const held = await ctx.get(Kind.contract, { workspace: pi, thing: provider });
		await held.setHeader!({ name: "x-team", value: "one" }, ctx);
		const usage = await ctx.get(Usage, {});
		await usage.setOn({ on: true }, ctx);
		const [plan] = await until(usage.plans, (now) => now.length === 1, within("the plan", ctx));
		assert.equal(plan!.problem, "configured");
	});
	assert.equal(fake.asked.length, 0);
});

it("lets nobody but an owner or a session's worker in", async () => {
	const eve = await person(t, { name: "Eve" }, context);
	await assert.rejects(as(eve, async (ctx) => (await ctx.get(Usage, {})).refresh({}, ctx)));
	await assert.rejects(as(owner, async (ctx) => (await ctx.get(SessionUsage, {})).limits({}, ctx)));
});

it("answers an agent, and says when reading is off", async () => {
	await signIn(t, owner, "anthropic", "Claude Max", context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
	const off = await script("return await tools.local__usage__tools__limits({});");
	assert.match(off, /switched off/);
	assert.equal(fake.asked.length, 0);
	await as(owner, async (ctx) => (await ctx.get(Usage, {})).setOn({ on: true }, ctx));
	const on = await script("return await tools.local__usage__tools__limits({});");
	assert.match(on, /"limit":\s*"Weekly Opus",\s*"usedPercent":\s*97,\s*"leftPercent":\s*3/, on);
	for (const secret of SECRETS) assert.ok(!on.includes(secret));
});

it("counts what a conversation uses from the plugin's first sight of it, each request once", async () => {
	h = await testHarness(t, { plugins: [ROOT] }, context);
	await script("return 1;");
	await as(owner, async (ctx) => {
		const usage = await ctx.get(Usage, {});
		// A list runs while followed.
		const followed = await usage.hours.watch(ctx);
		followed.start(async () => {});
		const tokens = () =>
			usage.hours.value.rows.reduce((sum, row) => sum + row.input + row.output + row.cacheRead + row.cacheWrite, 0);
		const ledger = async () => {
			const { durable } = await h!.harness(ctx);
			const used = await durable.snapshot(UsageDoc, ROOT_CONVERSATION_ID, ctx);
			return Object.values(used?.models ?? {}).reduce(
				(sum, one) => sum + one.input + one.output + one.cacheRead + one.cacheWrite,
				0,
			);
		};
		const first = await ledger();
		assert.ok(first > 0);
		await until(usage.hours, () => tokens() === first, within("the first run counted", ctx));
		await script("return 2;");
		const second = await ledger();
		assert.ok(second > first);
		await until(usage.hours, () => tokens() === second, within("the second run counted", ctx));
		assert.ok(usage.since.value > 0);
		await followed.stop();
	});
});

/** Runs `code` as the agent's script; what the model got back. */
async function script(code: string): Promise<string> {
	h!.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h!.ask("Go.", context)).status, "done");
	return h!.results().at(-1)!.text;
}

async function as<T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(run, context);
}

/** The files below `root` whose bytes hold one of `texts`. */
async function filesHolding(root: string, texts: readonly string[]): Promise<string[]> {
	const found: string[] = [];
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const bytes = await readFile(join(entry.parentPath, entry.name));
		if (texts.some((text) => bytes.includes(text))) found.push(entry.name);
	}
	return found;
}
