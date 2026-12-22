import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { answered, pageUrl } from "../plugin/ask.ts";
import { SecretStore } from "../plugin/secret-store.ts";

let root: string;
let store: SecretStore;
beforeEach(async () => {
	root = join(await mkdtemp(join(tmpdir(), "pi-secrets-")), "files");
	store = new SecretStore(root, 60_000);
});
afterEach(() => rm(join(root, ".."), { recursive: true, force: true }));

describe("the files", () => {
	it("are the owner's alone and hold the exact value", async () => {
		await store.save("r1", new Map([["API_KEY", "a'b\"$c d"]]));
		const { files } = (await store.find("r1"))!;
		assert.equal(await readFile(files.API_KEY!, "utf8"), "a'b\"$c d");
		assert.equal((await stat(files.API_KEY!)).mode & 0o777, 0o600);
		assert.equal((await stat(join(root, "r1"))).mode & 0o777, 0o700);
		assert.equal((await stat(root)).mode & 0o777, 0o700);
	});

	it("are replaced whole by a second save, leaving no partial", async () => {
		await store.save(
			"r1",
			new Map([
				["A", "1"],
				["B", "2"],
			]),
		);
		await store.save("r1", new Map([["A", "3"]]));
		assert.deepEqual(Object.keys((await store.find("r1"))!.files), ["A"]);
		assert.deepEqual(await readdir(root), ["r1"]);
	});

	it("go once their time is over, others stay", async () => {
		await store.save("old", new Map([["A", "1"]]));
		await store.save("new", new Map([["A", "1"]]));
		const past = new Date(Date.now() - 61_000);
		await utimes(join(root, "old"), past, past);
		assert.equal(await store.find("old"), undefined);
		await store.sweep();
		assert.deepEqual(await readdir(root), ["new"]);
	});

	it("never leave the folder", async () => {
		await assert.rejects(store.save("../x", new Map([["A", "1"]])));
		await assert.rejects(store.find(".."));
	});
});

describe("an answer", () => {
	const ask = { fields: [{ name: "USER" }, { name: "TOKEN", optional: true }] };
	it("needs every required field and nothing else", () => {
		assert.deepEqual([...answered(ask, { USER: " ann " })!], [["USER", "ann"]]);
		assert.equal(answered(ask, { TOKEN: "x" }), undefined);
		assert.equal(answered(ask, { USER: "  " }), undefined);
		assert.equal(answered(ask, { USER: "ann", OTHER: "x" }), undefined);
	});
	it("links only to web pages", () => {
		assert.equal(pageUrl("https://example.com/keys")?.host, "example.com");
		assert.equal(pageUrl("javascript:alert(1)"), undefined);
		assert.equal(pageUrl("file:///etc/passwd"), undefined);
	});
});
