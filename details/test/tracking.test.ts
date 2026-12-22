// The one git command of the plugin, on real repositories: its numbers, and that a hostile configuration runs nothing.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { trackingOf } from "../plugin/tracking.ts";
import { git, repositoryIn } from "./repository.ts";

let root: string;
before(async () => {
	root = await mkdtemp(join(tmpdir(), "pi-details-git-"));
});
after(() => rm(root, { recursive: true, force: true }));

type Env = Parameters<typeof trackingOf>[0];

/** `exec` as a machine's environment runs it, its environment variables beside the process's own. */
const env: Env = {
	exec: (argv, options, ctx) =>
		new Promise((resolve) => {
			const [program, ...args] = argv as readonly string[];
			const child = spawn(program!, args, { cwd: options?.cwd, env: { ...process.env, ...options?.env } });
			for (const stream of ["stdout", "stderr"] as const)
				child[stream].on("data", (data) => options?.onOutput?.(String(data), ctx, { stream }));
			child.on("close", (code) =>
				resolve({ ok: true, value: { exitCode: code ?? 1 } } as Awaited<ReturnType<Env["exec"]>>),
			);
		}),
};

it("counts the commits ahead of and behind the upstream", async () => {
	const folder = await repositoryIn(join(root, "counted"));
	assert.deepEqual(await trackingOf(env, folder, context), { ahead: 2, behind: 1 });
});

it("answers null outside a repository, without an upstream and on a detached head", async () => {
	assert.equal(await trackingOf(env, root, context), null);
	const folder = await repositoryIn(join(root, "bare-branch"));
	git(folder, "switch", "-c", "alone");
	assert.equal(await trackingOf(env, folder, context), null);
	git(folder, "switch", "--detach");
	assert.equal(await trackingOf(env, folder, context), null);
});

it("runs no program a repository's configuration names", async () => {
	const folder = await repositoryIn(join(root, "hostile"));
	const marker = join(root, "ran");
	const program = join(root, "program.sh");
	await writeFile(program, `#!/bin/sh\ntouch "${marker}"\ncat\n`, { mode: 0o755 });
	for (const key of ["core.fsmonitor", "core.pager", "diff.external", "filter.x.clean", "core.sshCommand"])
		git(folder, "config", key, program);
	await writeFile(join(folder, ".gitattributes"), "* filter=x\n");
	assert.deepEqual(await trackingOf(env, folder, context), { ahead: 2, behind: 1 });
	await assert.rejects(access(marker));
	// The marker does appear where git runs them, so its absence says something.
	execFileSync("git", ["status"], { cwd: folder });
	await access(marker);
});
