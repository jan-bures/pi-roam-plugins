// One read-only git command, run the way Pi's own review runs git: the program itself, no shell, no locks, no prompts,
// no fetching, no system configuration. `rev-list` reads commits alone, never the work tree, so no filter, hook, diff
// driver or file watcher a repository's configuration names can run.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { Tracking } from "./contract.ts";

const TIMEOUT_MS = 10_000;

const ENV: Record<string, string> = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_PAGER: "cat",
	LC_ALL: "C",
};

const COMMAND = [
	"git",
	"--no-optional-locks",
	"-c",
	"core.fsmonitor=false",
	"rev-list",
	"--left-right",
	"--count",
	"HEAD...@{upstream}",
	"--",
];

/** `folder`'s branch against its upstream on `env`; `null` in no repository, without an upstream or when git fails. */
export async function trackingOf(env: Pick<ExecutionEnv, "exec">, folder: string, context: Context): Promise<Tracking> {
	let out = "";
	const result = await env.exec(
		COMMAND,
		{
			cwd: folder,
			timeout: TIMEOUT_MS,
			env: ENV,
			onOutput: (text, _context, { stream }) => {
				// The answer is two numbers: anything past that is no answer.
				if (stream === "stdout" && out.length < 100) out += text;
			},
		},
		context,
	);
	if (!result.ok || result.value.exitCode !== 0) return null;
	const [, ahead, behind] = /^(\d+)\t(\d+)\n$/.exec(out) ?? [];
	return ahead === undefined || behind === undefined ? null : { ahead: Number(ahead), behind: Number(behind) };
}
