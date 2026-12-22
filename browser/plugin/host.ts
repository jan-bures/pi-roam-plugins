// The one Chromium of this Pi and the sessions' browsers in it. It starts with the first page opened and stops when the
// last session's browser closed, by a person, an agent or idleness; a crash leaves every session without one, and the
// next page opened starts it again.

import { join } from "node:path";
import type { PiAddress } from "./address.ts";
import { Chrome, findChrome, sweepProfiles } from "./chrome.ts";
import { Guard } from "./guard.ts";
import { IDLE_MS, MAX_SESSIONS, SWEEP_MS } from "./limits.ts";
import type { Cdp, CdpEvent } from "./pipe.ts";
import { SessionBrowser, SIZES, type Watcher } from "./session-browser.ts";
import { Refused, type Send, type Tab } from "./tab.ts";
import type { BrowserState } from "./wire.ts";

export type HostOptions = {
	readonly home: string;
	readonly pi: () => PiAddress;
	/** The browser the owner named, if any. */
	readonly executable: () => string | undefined;
	readonly memoryMib?: number;
	readonly idleMs?: number;
	readonly sweepMs?: number;
	readonly holdMs?: number;
	readonly holdWaitMs?: number;
};

type Running = { readonly chrome: Chrome; readonly guard: Guard };

export class BrowserHost {
	readonly #options: HostOptions;
	readonly #folder: string;
	readonly #sessions = new Map<string, SessionBrowser>();
	readonly #watchers = new Map<string, Set<Watcher>>();
	/** Starts, stops and new contexts, one after another. */
	#turn: Promise<unknown> = Promise.resolve();
	#running: Running | undefined;
	#swept = false;
	#stopped = false;
	readonly #timer: ReturnType<typeof setInterval>;

	constructor(options: HostOptions) {
		this.#options = options;
		this.#folder = join(options.home, ".local", "state", "pi-roam-browser");
		this.#timer = setInterval(() => void this.#sweep(), options.sweepMs ?? SWEEP_MS);
		this.#timer.unref();
	}

	/** The browser's process, while it runs. */
	get pid(): number | undefined {
		return this.#running?.chrome.pid;
	}

	find(session: string): SessionBrowser | undefined {
		return this.#sessions.get(session);
	}

	state(session: string, ended = false): BrowserState {
		return this.#sessions.get(session)?.state() ?? { ...NONE, problem: ended ? "ended" : null };
	}

	/** The session's browser, started when it has none. */
	open(session: string): Promise<SessionBrowser> {
		return this.#inTurn(async () => {
			const held = this.#sessions.get(session);
			if (held !== undefined) return held;
			if (this.#stopped) throw new Refused("the browser is restarting; try again");
			if (this.#sessions.size >= MAX_SESSIONS && !(await this.#makeRoom()))
				throw new Refused(`${MAX_SESSIONS} sessions have a browser open already; close one there first`);
			const { chrome, guard } = await this.#start();
			const send: Send = (method, params, id) => chrome.pipe.send(method, params, id);
			const { browserContextId } = await send("Target.createBrowserContext", { disposeOnDetach: true });
			await send("Browser.setDownloadBehavior", { behavior: "deny", browserContextId });
			const { holdMs, holdWaitMs } = this.#options;
			const browser = new SessionBrowser(
				{ context: browserContextId, send, guard, holdMs, holdWaitMs },
				this.#watchersOf(session),
			);
			this.#sessions.set(session, browser);
			return browser;
		});
	}

	/** A new tab in the session's browser, shown. */
	async tab(session: string): Promise<{ browser: SessionBrowser; tab: Tab }> {
		const browser = await this.open(session);
		browser.usedAt = Date.now();
		return { browser, tab: await browser.open() };
	}

	close(session: string): Promise<void> {
		return this.#inTurn(() => this.#close(session, false));
	}

	/** Shows the session's browser in a window until the answer is called. */
	watch(session: string, watcher: Watcher): () => void {
		const watchers = this.#watchersOf(session);
		watchers.add(watcher);
		this.#sessions.get(session)?.watchersChanged();
		return () => {
			watchers.delete(watcher);
			const browser = this.#sessions.get(session);
			if (browser !== undefined) {
				browser.usedAt = Date.now();
				browser.watch();
				browser.watchersChanged();
			} else if (watchers.size === 0) this.#watchers.delete(session);
		};
	}

	async stop(): Promise<void> {
		this.#stopped = true;
		clearInterval(this.#timer);
		await this.#inTurn(() => this.#stop());
	}

	#watchersOf(session: string): Set<Watcher> {
		let watchers = this.#watchers.get(session);
		if (watchers === undefined) {
			watchers = new Set();
			this.#watchers.set(session, watchers);
		}
		return watchers;
	}

	#inTurn<T>(run: () => Promise<T>): Promise<T> {
		const turn = this.#turn.then(run);
		this.#turn = turn.catch(() => {});
		return turn;
	}

	async #start(): Promise<Running> {
		if (this.#running !== undefined) return this.#running;
		const setting = this.#options.executable();
		const executable = await findChrome(setting, this.#options.home);
		if (executable === undefined)
			throw new Refused(
				setting === undefined
					? "no Chrome or Chromium was found on Pi's machine"
					: "the browser named in local.browser.json is not there, or is no program",
			);
		if (!this.#swept) await sweepProfiles(this.#folder);
		this.#swept = true;
		const guard = await Guard.start(this.#options.pi);
		try {
			let running: Running | undefined;
			const chrome = await Chrome.start({
				executable,
				folder: this.#folder,
				proxyPort: guard.port,
				memoryMib: this.#options.memoryMib,
				onEvent: (event) => this.#event(event),
				onExit: () => {
					if (running === undefined || this.#running !== running) return;
					this.#running = undefined;
					void guard.stop();
					this.#ended();
				},
			});
			running = { chrome, guard };
			this.#running = running;
			await chrome.pipe.send("Target.setDiscoverTargets", { discover: true, filter: PAGES });
			await chrome.pipe.send("Target.setAutoAttach", {
				autoAttach: true,
				waitForDebuggerOnStart: true,
				flatten: true,
				filter: PAGES,
			});
			return running;
		} catch (error) {
			if (this.#running === undefined) await guard.stop();
			else await this.#stop();
			throw new Refused(error instanceof Error ? error.message : "the browser did not start");
		}
	}

	async #stop(): Promise<void> {
		const running = this.#running;
		this.#running = undefined;
		this.#ended();
		if (running === undefined) return;
		await running.chrome.stop();
		await running.guard.stop();
	}

	/** The process is gone, or going: no session has a browser. */
	#ended(): void {
		const sessions = [...this.#sessions];
		this.#sessions.clear();
		for (const [session, browser] of sessions) {
			browser.end();
			for (const watcher of this.#watchersOf(session)) watcher.state(this.state(session, true));
		}
	}

	async #close(session: string, idle: boolean): Promise<void> {
		const browser = this.#sessions.get(session);
		if (browser === undefined) return;
		this.#sessions.delete(session);
		browser.end();
		for (const watcher of this.#watchersOf(session)) watcher.state(this.state(session, idle));
		if (this.#sessions.size === 0) return this.#stop();
		await this.#running?.chrome.pipe
			.send("Target.disposeBrowserContext", { browserContextId: browser.context })
			.catch(() => {});
	}

	/** Closes what nobody watched or used for a while; it counts as used while a window shows it. */
	async #sweep(): Promise<void> {
		const before = Date.now() - (this.#options.idleMs ?? IDLE_MS);
		for (const [session, browser] of this.#sessions)
			if (browser.usedAt < before && !this.#watched(session))
				await this.#inTurn(() => this.#close(session, true)).catch(() => {});
	}

	#watched(session: string): boolean {
		return [...this.#watchersOf(session)].some(({ visible }) => visible);
	}

	/** Closes the browser used longest ago, if one is neither watched nor used in the last minutes. */
	async #makeRoom(): Promise<boolean> {
		const [oldest] = [...this.#sessions]
			.filter(([session, { usedAt }]) => !this.#watched(session) && usedAt < Date.now() - 2 * 60_000)
			.sort(([, a], [, b]) => a.usedAt - b.usedAt);
		if (oldest === undefined) return false;
		await this.#close(oldest[0], true);
		return true;
	}

	#event(event: CdpEvent): void {
		const { method, params, sessionId } = event;
		if (sessionId !== undefined) {
			for (const browser of this.#sessions.values()) browser.event(event);
			return;
		}
		switch (method) {
			case "Target.attachedToTarget":
				this.#in(params.targetInfo)?.attached(params.sessionId, params.targetInfo.targetId);
				return;
			case "Target.targetInfoChanged":
				for (const tab of this.#in(params.targetInfo)?.tabs.values() ?? [])
					if (tab.target === params.targetInfo.targetId) tab.titled(params.targetInfo.title);
				return;
			case "Target.detachedFromTarget":
				this.#running?.chrome.pipe.drop(params.sessionId);
				return;
			case "Target.targetDestroyed":
				for (const [session, browser] of this.#sessions)
					if (
						[...browser.tabs.values()].some(({ target }) => target === params.targetId) &&
						!browser.detached(params.targetId)
					)
						void this.close(session);
				return;
		}
	}

	#in(target: Cdp): SessionBrowser | undefined {
		return [...this.#sessions.values()].find(({ context }) => context === target.browserContextId);
	}
}

const PAGES = [{ type: "page" }, { exclude: true }];

const NONE: BrowserState = {
	live: false,
	tabs: [],
	active: null,
	loading: false,
	problem: null,
	viewport: "desktop",
	...SIZES.desktop,
	control: "free",
};
