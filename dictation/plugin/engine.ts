// The speech engine as the server uses it: one child process (`engine-child.ts`), started at the first need, given one
// recording at a time, and stopped after some idle minutes, as it holds about 900 MB.

import { type ChildProcess, fork } from "node:child_process";
import { freemem } from "node:os";
import type { FromEngine, ToEngine } from "./engine-child.ts";
import type { ModelFiles } from "./model-files.ts";

const THREADS = 4;
const IDLE_MS = 5 * 60_000;
/** The model's size in memory and room for a long recording: below it, loading would push the machine into swap. */
const MEMORY_NEEDED = 1.5 * 1024 ** 3;
const LOAD_MS = 90_000;
const JOB_MS = 4 * 60_000;

/** Why the engine gave no text. Its message is for the log and never holds words that were heard. */
export class EngineFailure extends Error {
	readonly why: "memory" | "failed";
	constructor(why: "memory" | "failed", message: string) {
		super(message);
		this.why = why;
	}
}

type Running = {
	readonly child: ChildProcess;
	/** The model it loaded, by its encoder's path. */
	readonly encoder: string;
	readonly loaded: Promise<void>;
	/** Rejects when the process ends, however it does. */
	readonly ended: Promise<never>;
};

export class Engine {
	readonly #entry: string;
	readonly #idleMs: number;
	readonly #free: () => number;
	#running: Running | undefined;
	#idle: NodeJS.Timeout | undefined;
	#last: Promise<unknown> = Promise.resolve();
	#jobs = 0;
	#working = 0;

	constructor(entry: string, options: { readonly idleMs?: number; readonly free?: () => number } = {}) {
		this.#entry = entry;
		this.#idleMs = options.idleMs ?? IDLE_MS;
		// On Linux Node answers the memory available, reclaimable caches included.
		this.#free = options.free ?? freemem;
	}

	/** The child's process id while it runs. */
	get pid(): number | undefined {
		return this.#running?.child.pid;
	}

	/** Starts loading the model `files` unless it is loaded; throws where memory is short. */
	warm(files: ModelFiles): void {
		// A recording under way with another model: it keeps its process, and the next one changes it.
		if (this.#working === 0) this.#start(files);
	}

	/** The words in recording `pcm` (16-bit, 16 kHz, mono), after the recordings before it. */
	transcribe(files: ModelFiles, pcm: Uint8Array, signal: AbortSignal | undefined): Promise<string> {
		const turn = this.#last.then(async () => {
			signal?.throwIfAborted();
			this.#working++;
			try {
				return await this.#run(files, pcm, signal);
			} finally {
				this.#working--;
				this.#rest();
			}
		});
		this.#last = turn.catch(() => {});
		return turn;
	}

	/** Ends the child process, if one runs. */
	stop(): void {
		clearTimeout(this.#idle);
		const running = this.#running;
		this.#running = undefined;
		// Nothing is lost: it keeps no state, and its own exit would run destructors under a working inference.
		running?.child.kill("SIGKILL");
	}

	async #run(files: ModelFiles, pcm: Uint8Array, signal: AbortSignal | undefined): Promise<string> {
		const running = this.#start(files);
		clearTimeout(this.#idle);
		await running.loaded;
		signal?.throwIfAborted();
		const job = ++this.#jobs;
		const { child } = running;
		const answer = Promise.withResolvers<string>();
		const heard = (message: FromEngine) => {
			if (message.kind === "loaded" || message.job !== job) return;
			if (message.kind === "text") answer.resolve(message.text);
			else answer.reject(new EngineFailure("failed", `the speech engine failed: ${message.error}`));
		};
		const cancel = () => child.connected && child.send({ kind: "cancel", job } satisfies ToEngine);
		child.on("message", heard);
		signal?.addEventListener("abort", cancel, { once: true });
		const late = setTimeout(() => {
			answer.reject(new EngineFailure("failed", "the speech engine took too long"));
			this.stop();
		}, JOB_MS);
		try {
			child.send({ kind: "transcribe", job, pcm } satisfies ToEngine);
			return await Promise.race([answer.promise, running.ended]);
		} finally {
			clearTimeout(late);
			child.off("message", heard);
			signal?.removeEventListener("abort", cancel);
		}
	}

	#start(files: ModelFiles): Running {
		if (this.#running !== undefined && this.#running.encoder !== files.encoder) this.stop();
		if (this.#running === undefined) {
			const free = this.#free();
			if (free < MEMORY_NEEDED)
				throw new EngineFailure("memory", `only ${Math.round(free / 1024 ** 2)} MB of memory are free`);
			this.#running = this.#spawn(files);
		}
		this.#rest();
		return this.#running;
	}

	#spawn(files: ModelFiles): Running {
		const child = fork(this.#entry, [], {
			// The server's own flags and environment (keys may be in it) are not the engine's business.
			execArgv: ["--disable-warning=ExperimentalWarning"],
			env: {},
			serialization: "advanced",
			stdio: ["ignore", "ignore", "pipe", "ipc"],
		});
		// The native library's complaints: files and settings, never what was heard.
		let complaints = "";
		child.stderr?.setEncoding("utf8").on("data", (text: string) => {
			complaints = (complaints + text).slice(-2000);
		});
		const ended = new Promise<never>((_resolve, reject) => {
			child.once("error", (error) => reject(new EngineFailure("failed", String(error))));
			child.once("close", (code, signal) => {
				if (this.#running?.child === child) this.#running = undefined;
				reject(new EngineFailure("failed", `the speech engine ended (${signal ?? code}): ${complaints.trim()}`));
			});
		});
		const loaded = new Promise<void>((resolve, reject) => {
			const late = setTimeout(() => {
				reject(new EngineFailure("failed", "the speech model took too long to load"));
				child.kill("SIGKILL");
			}, LOAD_MS);
			child.once("message", () => {
				clearTimeout(late);
				resolve();
			});
			ended.catch((error) => {
				clearTimeout(late);
				reject(error);
			});
		});
		// Ending while nobody waits (idle, or warmed and never used) is no unhandled rejection.
		loaded.catch(() => {});
		child.send({ kind: "load", files, threads: THREADS } satisfies ToEngine);
		return { child, encoder: files.encoder, loaded, ended };
	}

	/** Stops the child once nothing used it for a while. */
	#rest(): void {
		clearTimeout(this.#idle);
		if (this.#working > 0) return;
		this.#idle = setTimeout(() => this.stop(), this.#idleMs);
		this.#idle.unref();
	}
}
