// The files saved secrets live in: `<root>/<request>/<FIELD>`, folders 0700 and files 0600. A request's folder is
// written whole beside its place and renamed in, so a reader never sees half of it.

import { randomUUID } from "node:crypto";
import { chmod, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

export class SecretStore {
	readonly #root: string;
	readonly #keepMs: number;

	constructor(root: string, keepMs: number) {
		this.#root = root;
		this.#keepMs = keepMs;
	}

	/** Saves `values` as `request`'s files, replacing any left by a save that failed. */
	async save(request: string, values: ReadonlyMap<string, string>): Promise<void> {
		const folder = this.#folder(request);
		await mkdir(this.#root, { recursive: true, mode: 0o700 });
		await chmod(this.#root, 0o700);
		const partial = join(this.#root, `.partial-${randomUUID()}`);
		try {
			await mkdir(partial, { mode: 0o700 });
			for (const [name, value] of values) await writeFile(join(partial, name), value, { flag: "wx", mode: 0o600 });
			await rm(folder, { recursive: true, force: true });
			await rename(partial, folder);
		} catch (error) {
			await rm(partial, { recursive: true, force: true });
			throw error;
		}
	}

	async remove(request: string): Promise<void> {
		await rm(this.#folder(request), { recursive: true, force: true });
	}

	/** `request`'s files by field and when they go; undefined once they are gone. */
	async find(request: string): Promise<{ files: Record<string, string>; expiresAt: number } | undefined> {
		const folder = this.#folder(request);
		try {
			const expiresAt = Math.floor((await stat(folder)).mtimeMs) + this.#keepMs;
			if (expiresAt <= Date.now()) return undefined;
			const names = await readdir(folder);
			return { files: Object.fromEntries(names.map((name) => [name, join(folder, name)])), expiresAt };
		} catch (error) {
			if (isMissing(error)) return undefined;
			throw error;
		}
	}

	/** Deletes what is past its time, and what a crashed save left. */
	async sweep(): Promise<void> {
		let names: string[];
		try {
			names = await readdir(this.#root);
		} catch (error) {
			if (isMissing(error)) return;
			throw error;
		}
		for (const name of names) {
			const path = join(this.#root, name);
			// Another sweep, or an agent done with a secret, may delete it first.
			const at = await stat(path).catch(() => undefined);
			// A save takes milliseconds: a partial a minute old was abandoned.
			const keep = name.startsWith(".partial-") ? 60_000 : this.#keepMs;
			if (at !== undefined && at.mtimeMs + keep <= Date.now()) await rm(path, { recursive: true, force: true });
		}
	}

	#folder(request: string): string {
		if (!/^[A-Za-z0-9_-]{1,128}$/.test(request)) throw new Error("secrets: not a request id");
		return join(this.#root, request);
	}
}

function isMissing(error: unknown): boolean {
	return error instanceof Error && "code" in error && error.code === "ENOENT";
}
