// The whole way on a real server: an agent's script asks, a person saves, the agent finds the file.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	until,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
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
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SecretAnswers, SecretFiles } from "../plugin/contract.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));
const MARKER = "sk-marker-7f3a9c1e5b";

let t: TestServer;
let h: TestHarness;
let owner: PagePerson;
let folder: string;

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pi-secrets-work-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const machine = await t.host.root(async (ctx) => {
		const device = await ctx.get(OneThing, { kind: ThisDevice.name });
		return until(device.thing, (id) => id !== "", within("this device", ctx));
	}, context);
	h = await testHarness(
		t,
		{ plugins: [ROOT], location: { machine: machine as never, folder: ids.folder(folder) } as never },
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

it("keeps a saved value out of everything stored and everything the model gets", async () => {
	const request = await ask();
	await save(owner, request, { API_KEY: ` ${MARKER} ` });

	const found = await script(`return await tools.local__secrets__tools__files({ request: "${request}" });`);
	const { status, files } = json(found);
	assert.equal(status, "resolved");
	const path = files.API_KEY as string;
	assert.ok(path.startsWith(t.home), "in the machine's home, not Pi's hidden data");
	assert.equal(await readFile(path, "utf8"), MARKER);
	assert.equal((await stat(path)).mode & 0o777, 0o600);
	assert.ok(!found.includes(MARKER), "the tool answers paths, never values");
	assert.deepEqual(await filesHolding(t.dataDir, MARKER), []);

	// Answered once: nobody replaces the value.
	await assert.rejects(save(owner, request, { API_KEY: "other" }));
	assert.equal(await readFile(path, "utf8"), MARKER);
});

it("refuses values that were not asked for, and keeps the request open", async () => {
	const request = await ask();
	await assert.rejects(save(owner, request, { OTHER: MARKER }));
	await assert.rejects(save(owner, request, {}));
	await save(owner, request, { API_KEY: MARKER });
});

it("refuses a person outside the session, and saves nothing of theirs", async () => {
	const request = await ask();
	const eve = await person(t, { name: "Eve" }, context);
	await assert.rejects(save(eve, request, { API_KEY: MARKER }));
	const { status, files } = json(
		await script(`return await tools.local__secrets__tools__files({ request: "${request}" });`),
	);
	assert.deepEqual([status, files], ["open", {}]);
});

it("tells the agent of a decline, with no file", async () => {
	const request = await ask();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	const answer = json(await script(`return await tools.local__secrets__tools__files({ request: "${request}" });`));
	assert.deepEqual([answer.status, answer.files], ["declined", {}]);
	assert.match(answer.note, /Don't ask for it in chat/);
});

it("gives a person no files, and an agent no save", async () => {
	const request = await ask();
	await assert.rejects(as(owner, async (ctx) => (await ctx.get(SecretFiles, {})).find({ request }, ctx)));
	await assert.rejects(
		h.host.root(
			async (ctx) => (await ctx.get(SecretAnswers, { request })).save({ values: { API_KEY: "x" } }, ctx),
			context,
		),
	);
});

it("refuses a link that is no web page, and a name asked twice", async () => {
	const bad = await script(call('fields: [{ name: "A" }], url: "javascript:alert(1)"'));
	assert.match(bad, /http or https/);
	const twice = await script(call('fields: [{ name: "A" }, { name: "A" }]'));
	assert.match(twice, /same name/);
});

function call(rest: string): string {
	return `return await tools.local__secrets__tools__request({ label: "Example key", why: "To test.", ${rest} });`;
}

/** Runs `code` as the agent's script; what the model got back. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
		// A settled request's notice may start a turn of its own.
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	return h.results().at(-1)!.text;
}

async function ask(): Promise<RequestId> {
	const answer = await script(call('fields: [{ name: "API_KEY" }]'));
	assert.match(answer, /"status":\s*"open"/, answer);
	const rows = await as(
		owner,
		async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx)).rows,
	);
	assert.equal(rows.length, 1);
	return rows[0]!.request;
}

function save(who: PagePerson, request: RequestId, values: Record<string, string>) {
	return as(who, async (ctx) => (await ctx.get(SecretAnswers, { request })).save({ values }, ctx));
}

async function as<T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(run, context);
}

function json(text: string) {
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

/** The files below `root` whose bytes hold `text`. */
async function filesHolding(root: string, text: string): Promise<string[]> {
	const found: string[] = [];
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const path = join(entry.parentPath, entry.name);
		if ((await readFile(path)).includes(text)) found.push(path);
	}
	return found;
}
