// Finds a Chromium and runs it: headless, sandboxed, on a pipe, in a profile folder of its own made for the run and
// removed after it. It gets none of the server's environment, which may hold keys.

import { type ChildProcess, spawn } from "node:child_process";
import { access, constants, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { MEMORY_MIB, SWAP_MIB } from "./limits.ts";
import { type CdpEvent, Pipe } from "./pipe.ts";

const INSTALLED = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];

const STOP_MS = 3_000;

/** The browser to run: `setting` when given (never another in its place), else the first one found. */
export async function findChrome(setting: string | undefined, home: string): Promise<string | undefined> {
	if (setting !== undefined) return (await runs(setting)) ? setting : undefined;
	for (const path of INSTALLED) if (await runs(path)) return path;
	const root = join(home, ".cache", "ms-playwright");
	const versions = (await readdir(root).catch(() => []))
		.filter((name) => /^chromium-\d+$/.test(name))
		.sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
	for (const version of versions)
		for (const folder of ["chrome-linux64", "chrome-linux"]) {
			const path = join(root, version, folder, "chrome");
			if (await runs(path)) return path;
		}
	return undefined;
}

function runs(path: string): Promise<boolean> {
	return access(path, constants.X_OK).then(
		() => true,
		() => false,
	);
}

export type ChromeOptions = {
	readonly executable: string;
	/** The folder the run's profile is made in. */
	readonly folder: string;
	/** The guarding proxy every request goes through. */
	readonly proxyPort: number;
	/** The memory it may take, in MiB (`MEMORY_MIB` when left out). */
	readonly memoryMib?: number | undefined;
	readonly onEvent: (event: CdpEvent) => void;
	/** The process ended, by `stop` or by itself. */
	readonly onExit: () => void;
};

export class Chrome {
	readonly pipe: Pipe;
	readonly pid: number;
	readonly #child: ChildProcess;
	readonly #exited: Promise<void>;

	private constructor(child: ChildProcess, pipe: Pipe, exited: Promise<void>) {
		this.#child = child;
		this.pid = child.pid!;
		this.pipe = pipe;
		this.#exited = exited;
	}

	/**
	 * Starts it in a systemd scope of its own where there is one, else directly. In Pi's own cgroup a page the kernel
	 * ends for memory counts as Pi's failure, and systemd stops all of Pi.
	 */
	static async start(options: ChromeOptions): Promise<Chrome> {
		const scope = await scopeOf(options.memoryMib);
		if (scope !== undefined)
			try {
				return await Chrome.#start(options, scope);
			} catch (error) {
				console.warn("browser: no systemd scope of its own, so Chromium shares Pi's memory limits", error);
			}
		return Chrome.#start(options, undefined);
	}

	static async #start(options: ChromeOptions, scope: Scope | undefined): Promise<Chrome> {
		await mkdir(options.folder, { recursive: true, mode: 0o700 });
		const profile = await mkdtemp(join(options.folder, "run-"));
		// Its lock is a socket in the temporary folder, and a socket's path has room for 107 characters.
		const temporary = profile.length > 60 ? "/tmp" : profile;
		const env = { PATH: "/usr/bin:/bin", HOME: profile, LANG: process.env.LANG ?? "C.UTF-8", TMPDIR: temporary };
		const command = [options.executable, ...flags(profile, options.proxyPort)];
		// The scope's program becomes `env`, then Chromium: one process, with this one's pipes and group. Chromium gets
		// `env` alone, not the address of the user manager, through which it could start programs outside its sandbox.
		const [program, ...args] =
			scope === undefined
				? command
				: [
						...scope.command,
						"/usr/bin/env",
						"-i",
						...Object.entries(env).map(([key, value]) => `${key}=${value}`),
						...command,
					];
		const child = spawn(program!, args, {
			// Its own process group, so its helpers can be stopped with it.
			detached: true,
			stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"],
			env: scope?.env ?? env,
		});
		let said = "";
		child.stderr!.setEncoding("utf8").on("data", (text: string) => {
			said = (said + text).slice(-4_000);
		});
		const kill = () => killGroup(child);
		process.once("exit", kill);
		const exited = new Promise<void>((resolve) => {
			const ended = async () => {
				process.off("exit", kill);
				killGroup(child);
				await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
				resolve();
			};
			child.once("exit", () => void ended());
			child.once("error", () => void ended());
		});
		const pipe = new Pipe(child.stdio[3] as never, child.stdio[4] as never, options.onEvent);
		child.once("exit", () => {
			pipe.close();
			options.onExit();
		});
		try {
			await pipe.send("Browser.getVersion");
		} catch {
			killGroup(child);
			await exited;
			throw new Error(startProblem(said));
		}
		return new Chrome(child, pipe, exited);
	}

	async stop(): Promise<void> {
		this.pipe.send("Browser.close").catch(() => {});
		const timer = setTimeout(() => killGroup(this.#child), STOP_MS);
		await this.#exited;
		clearTimeout(timer);
	}
}

type Scope = { readonly command: readonly string[]; readonly env: Readonly<Record<string, string>> };

/** What starts a program in a scope of the user's systemd; `undefined` where none runs. */
async function scopeOf(memoryMib = MEMORY_MIB): Promise<Scope | undefined> {
	const runtime = process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.()}`;
	if (!(await runs("/usr/bin/systemd-run")) || !(await exists(join(runtime, "systemd", "private")))) return undefined;
	const limits = [
		`MemoryMax=${memoryMib}M`,
		`MemorySwapMax=${Math.min(SWAP_MIB, memoryMib)}M`,
		// One page ended for memory leaves the others running.
		"OOMPolicy=continue",
	];
	return {
		command: [
			"/usr/bin/systemd-run",
			"--user",
			"--scope",
			"--quiet",
			"--collect",
			"--description=Pi Roam browser",
			...limits.flatMap((limit) => ["-p", limit]),
			"--",
		],
		env: {
			PATH: "/usr/bin:/bin",
			XDG_RUNTIME_DIR: runtime,
			...(process.env.DBUS_SESSION_BUS_ADDRESS === undefined
				? {}
				: { DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS }),
		},
	};
}

function exists(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false,
	);
}

/** Removes profiles a killed server left. Only one server runs on a home, so none is in use at its start. */
export async function sweepProfiles(folder: string): Promise<void> {
	for (const name of await readdir(folder).catch(() => []))
		if (name.startsWith("run-")) await rm(join(folder, name), { recursive: true, force: true }).catch(() => {});
}

function killGroup(child: ChildProcess): void {
	if (child.pid === undefined) return;
	try {
		process.kill(-child.pid, "SIGKILL");
	} catch {
		// Already gone.
	}
}

function startProblem(said: string): string {
	return /sandbox/i.test(said)
		? "Chromium can't start with its sandbox on this machine, and it is not run without it"
		: `Chromium did not start: ${said.trim().split("\n").at(-1) ?? "it said nothing"}`;
}

function flags(profile: string, proxyPort: number): string[] {
	return [
		"--headless=new",
		"--remote-debugging-pipe",
		`--user-data-dir=${profile}`,
		`--proxy-server=http://127.0.0.1:${proxyPort}`,
		// Loopback goes through the proxy too: without this Chromium skips it for localhost.
		"--proxy-bypass-list=<-loopback>",
		"--webrtc-ip-handling-policy=disable_non_proxied_udp",
		"--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
		"--disable-quic",
		"--disable-gpu",
		"--disable-extensions",
		"--disable-component-extensions-with-background-pages",
		"--disable-sync",
		"--disable-background-networking",
		"--disable-component-update",
		"--disable-default-apps",
		"--disable-breakpad",
		"--disable-dev-shm-usage",
		"--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication",
		"--no-first-run",
		"--no-default-browser-check",
		"--no-pings",
		"--password-store=basic",
		"--mute-audio",
		"--disk-cache-size=33554432",
		"--renderer-process-limit=6",
		"--window-size=1280,800",
		"--no-startup-window",
	];
}
