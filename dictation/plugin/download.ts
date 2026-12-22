// The model's download from its official release: to a folder of its own, checked against the pinned size and checksum
// before anything reads it, and put in place whole.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, open, rename, rm, statfs } from "node:fs/promises";
import { basename, join } from "node:path";
import { MODEL_NAME, type ReleaseFile } from "./release.ts";

export class DownloadFailure extends Error {
	readonly why: "network" | "checksum" | "space" | "unpack";
	constructor(why: DownloadFailure["why"], cause?: unknown) {
		super(`the model's download failed: ${why}`, { cause });
		this.why = why;
	}
}

export type DownloadOptions = {
	readonly archive: ReleaseFile;
	readonly vad: ReleaseFile;
	/** The folder the model's folder goes into. */
	readonly into: string;
	/** The bytes that must be free there: the archive beside what it unpacks to. */
	readonly space: number;
	readonly signal: AbortSignal;
	readonly received: (bytes: number) => void;
	readonly unpacking: () => void;
};

/** Downloads and unpacks the model; its folder. Leaves nothing half done behind. */
export async function downloadModel(options: DownloadOptions): Promise<string> {
	const { archive, vad, into, signal } = options;
	const work = join(into, "download");
	const target = join(into, MODEL_NAME);
	await rm(work, { recursive: true, force: true });
	await mkdir(work, { recursive: true });
	try {
		const { bavail, bsize } = await statfs(work);
		if (bavail * bsize < options.space) throw new DownloadFailure("space");
		const packed = join(work, "model.tar.bz2");
		await fetched(archive, packed, signal, options.received);
		options.unpacking();
		await unpacked(packed, work, signal);
		const folder = join(work, MODEL_NAME);
		await fetched(vad, join(folder, basename(vad.url)), signal, () => {});
		await rm(target, { recursive: true, force: true });
		await rename(folder, target);
		return target;
	} finally {
		await rm(work, { recursive: true, force: true });
	}
}

async function fetched(
	{ url, bytes, sha256 }: ReleaseFile,
	path: string,
	signal: AbortSignal,
	received: (bytes: number) => void,
): Promise<void> {
	const hash = createHash("sha256");
	let size = 0;
	const file = await open(path, "w");
	try {
		const response = await fetch(url, { signal });
		if (!response.ok || response.body === null) throw new Error(`HTTP ${response.status}`);
		for await (const chunk of response.body) {
			size += chunk.length;
			if (size > bytes) throw new DownloadFailure("checksum");
			hash.update(chunk);
			await file.writeFile(chunk);
			received(size);
		}
	} catch (error) {
		signal.throwIfAborted();
		throw error instanceof DownloadFailure ? error : new DownloadFailure("network", error);
	} finally {
		await file.close();
	}
	if (size !== bytes || hash.digest("hex") !== sha256) throw new DownloadFailure("checksum");
}

function unpacked(archive: string, into: string, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const tar = spawn("tar", ["-xjf", archive, "-C", into], { stdio: "ignore", signal });
		const failed = (cause: unknown) => reject(signal.aborted ? signal.reason : new DownloadFailure("unpack", cause));
		tar.once("error", failed);
		tar.once("exit", (code) => (code === 0 ? resolve() : failed(`tar ended with ${code}`)));
	});
}
