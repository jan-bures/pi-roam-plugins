// The server's side on a real test server: who may dictate, what the route refuses, and a recording end to end.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Dictation, DictationSettings } from "../plugin/contract.ts";
import { MAX_BYTES } from "../plugin/limits.ts";
import { joined, MODEL_FOLDER, MODEL_SKIP, samplesOf, wavOf } from "./sound.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));

let t: TestServer;
let owner: PagePerson;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await signedIn(await machineOwner(t, context));
});
afterEach(() => t.close(context));

it("refuses a recording from nobody, and an address used twice", async () => {
	const url = await address(owner);
	const bare = url.split("?")[0]!;
	assert.equal((await post(bare, new Uint8Array(2))).status, 401);
	assert.equal((await post(url, new Uint8Array(3))).status, 400, "half a sample");
	assert.equal((await post(url, new Uint8Array(2))).status, 401, "the address is spent");
});

it("refuses a recording over the limit", async () => {
	assert.equal((await post(await address(owner), new Uint8Array(MAX_BYTES + 2))).status, 413);
});

it("says there is no model, before and after a recording", async () => {
	assert.deepEqual(await as(owner, async (ctx) => (await ctx.get(Dictation, {})).prepare({}, ctx)), {
		refused: "noModel",
	});
	const answer = await post(await address(owner), new Uint8Array(2));
	assert.deepEqual([answer.status, await answer.json()], [409, { refused: "noModel" }]);
});

it("lets only people dictate", async () => {
	await assert.rejects(t.host.root(async (ctx) => (await ctx.get(Dictation, {})).address({}, ctx), context));
});

it("lets nobody but Pi's admins set the model up", async () => {
	const eve = await signedIn(await person(t, { name: "Eve" }, context));
	await assert.rejects(setFolder(eve, "/tmp"));
	await setFolder(owner, "/nowhere");
	await as(owner, async (ctx) => {
		const held = await settings(ctx);
		await until(held.folder!, (folder) => folder === "/nowhere", within("the folder", ctx));
		assert.deepEqual(held.model!.value, { kind: "missing" });
	});
	await assert.rejects(setFolder(owner, "relative"), "a full path only");
});

it("transcribes a recording and keeps nothing of it", { skip: MODEL_SKIP }, async () => {
	await setFolder(owner, MODEL_FOLDER);
	assert.deepEqual(await as(owner, async (ctx) => (await ctx.get(Dictation, {})).prepare({}, ctx)), { refused: "" });
	const sound = joined(samplesOf(wavOf("de")));
	const urls = await Promise.all([1, 2, 3, 4].map(() => address(owner)));
	const answers = await Promise.all(urls.map((url) => post(url, sound)));
	const texts = answers.filter(({ status }) => status === 200);
	assert.ok(texts.length >= 3, "three wait their turn");
	assert.ok(answers.every(({ status }) => status === 200 || status === 429));
	for (const answer of texts) assert.match(((await answer.json()) as { text: string }).text, /nur die Wurst hat zwei/);
	assert.deepEqual(await filesHolding(t.dataDir, "Wurst"), []);
	assert.deepEqual(await filesHolding(t.home, "Wurst"), []);
});

async function signedIn(who: PagePerson): Promise<PagePerson> {
	const issued = await t.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{
					person: who.person,
					name: who.name,
					provider: "test",
					subject: who.person,
					label: "test",
					kind: "browser",
				},
				ctx,
			),
		context,
	);
	return { ...who, signIn: issued.signIn };
}

/** On the server's own host: a test client gets a made-up sign-in, which signs no address. */
function as<T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(run, context, { principal: who });
}

async function address(who: PagePerson): Promise<string> {
	return (await as(who, async (ctx) => (await ctx.get(Dictation, {})).address({}, ctx))).url;
}

function post(url: string, body: Uint8Array): Promise<Response> {
	return fetch(new URL(url, `http://127.0.0.1:${t.port}`), { method: "POST", body: Buffer.from(body) });
}

async function settings(ctx: Ctx<PiRoamPrincipal>) {
	const { pi, thing } = await t.host.root(async (own) => {
		const one = await own.get(OneThing, { kind: DictationSettings.name });
		return {
			pi: await (await own.get(Things, {})).pi({}, own),
			thing: await until(one.thing, (id) => id !== "", within("the settings", own)),
		};
	}, context);
	return ctx.get(DictationSettings.contract, { workspace: pi, thing: thing as never });
}

function setFolder(who: PagePerson, folder: string) {
	return as(who, async (ctx) => (await settings(ctx)).setFolder!({ folder }, ctx));
}

async function filesHolding(root: string, text: string): Promise<string[]> {
	const found: string[] = [];
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const path = join(entry.parentPath, entry.name);
		if ((await readFile(path)).includes(text)) found.push(path);
	}
	return found;
}
