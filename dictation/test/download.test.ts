// The model's download, against a stand-in for the release: taken whole or not at all.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { downloadModel } from "../plugin/download.ts";
import { modelIn } from "../plugin/model-files.ts";
import { MODEL_NAME, type ReleaseFile } from "../plugin/release.ts";

let folder: string;
let server: Server;
let archive: ReleaseFile;
let vad: ReleaseFile;

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "dictation-download-"));
	const source = join(folder, "source", MODEL_NAME);
	await mkdir(source, { recursive: true });
	for (const name of ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"])
		await writeFile(join(source, name), name);
	const packed = join(folder, "model.tar.bz2");
	execFileSync("tar", ["-cjf", packed, "-C", join(folder, "source"), MODEL_NAME]);
	const files = new Map([
		["/model.tar.bz2", await readFile(packed)],
		["/silero_vad.onnx", Buffer.from("vad")],
	]);
	server = createServer((request, response) => response.end(files.get(request.url!)));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const release = (path: string): ReleaseFile => {
		const bytes = files.get(path)!;
		return { url: base + path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
	};
	archive = release("/model.tar.bz2");
	vad = release("/silero_vad.onnx");
});
afterEach(async () => {
	server.close();
	await rm(folder, { recursive: true, force: true });
});

const run = (
	files: { archive: ReleaseFile; vad: ReleaseFile; space?: number },
	signal = new AbortController().signal,
) => downloadModel({ space: 0, ...files, into: join(folder, "into"), signal, received: () => {}, unpacking: () => {} });

it("puts a checked model in place, usable", async () => {
	const at = await run({ archive, vad });
	assert.notEqual(await modelIn(at), undefined);
	assert.deepEqual(await readdir(join(folder, "into")), [MODEL_NAME], "nothing else left");
});

it("refuses a file that isn't the pinned one, and keeps nothing of it", async () => {
	await assert.rejects(run({ archive: { ...archive, sha256: "0".repeat(64) }, vad }), { why: "checksum" });
	await assert.rejects(run({ archive: { ...archive, bytes: 10 }, vad }), { why: "checksum" });
	await assert.rejects(run({ archive, vad: { ...vad, sha256: "0".repeat(64) } }), { why: "checksum" });
	assert.deepEqual(await readdir(join(folder, "into")), []);
});

it("ends when cancelled, short of space or without a connection", async () => {
	await assert.rejects(run({ archive, vad }, AbortSignal.abort()), { name: "AbortError" });
	await assert.rejects(run({ archive, vad, space: Number.MAX_SAFE_INTEGER }), { why: "space" });
	await assert.rejects(run({ archive: { ...archive, url: "http://127.0.0.1:1/" }, vad }), { why: "network" });
	assert.deepEqual(await readdir(join(folder, "into")), []);
});
