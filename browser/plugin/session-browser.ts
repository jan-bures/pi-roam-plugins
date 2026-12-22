// One session's browser: an isolated context with its tabs, one of them shown, seen alike by the people in the pane and
// the session's agents.
//
// Who goes first: a person. Any click or key of theirs holds the agents' actions back for `HOLD_MS`; Take control holds
// them until it is given back, or until `LEFT_MS` after the last window that could give it back closed. An agent's action
// waits a moment for that, then is refused with why; looking is never held. Agents' actions run one after another.

import type { Guard } from "./guard.ts";
import {
	FRAME_HEIGHT,
	FRAME_MS,
	FRAME_QUALITY,
	FRAME_WIDTH,
	HOLD_MS,
	HOLD_WAIT_MS,
	LEFT_MS,
	MAX_TABS,
	PICKS_MAX,
} from "./limits.ts";
import type { CdpEvent } from "./pipe.ts";
import { type Box, pause, Refused, type Send, type Size, Tab } from "./tab.ts";
import type { BrowserState, Viewport } from "./wire.ts";

export const SIZES: Readonly<Record<Viewport, Size>> = {
	desktop: { width: 1280, height: 800 },
	tablet: { width: 820, height: 1180 },
	phone: { width: 390, height: 844 },
};

/** A window showing the browser. */
export type Watcher = {
	/** Whether its person may act in the browser. */
	readonly acts: boolean;
	/** Whether it is on screen and has drawn what it got: it takes a frame now. */
	readonly ready: boolean;
	readonly visible: boolean;
	state(state: BrowserState): void;
	frame(jpeg: Buffer): void;
};

type Hold = { readonly kind: "free" } | { readonly kind: "acting"; until: number } | { readonly kind: "taken" };

export type SessionBrowserOptions = {
	readonly context: string;
	readonly send: Send;
	readonly guard: Guard;
	readonly holdMs?: number;
	readonly holdWaitMs?: number;
};

export class SessionBrowser {
	readonly context: string;
	readonly tabs = new Map<string, Tab>();
	readonly #send: Send;
	readonly #guard: Guard;
	readonly #holdMs: number;
	readonly #holdWaitMs: number;
	readonly #watchers: ReadonlySet<Watcher>;
	readonly #pictures = new Map<string, string>();
	#active: Tab | undefined;
	#viewport: Viewport = "desktop";
	#hold: Hold = { kind: "free" };
	#holdTimer: ReturnType<typeof setTimeout> | undefined;
	#agents: Promise<unknown> = Promise.resolve();
	#count = 0;
	#told = false;
	/** Tabs being opened by this browser: a page target that attaches otherwise is a page's own popup. */
	#opening = 0;
	#cast:
		| {
				readonly tab: Tab;
				waiting: number | undefined;
				last: number;
				timer: ReturnType<typeof setTimeout> | undefined;
		  }
		| undefined;
	/** The last picture asked for, and whether one of a part of the page is being taken. */
	#pictured: Promise<unknown> = Promise.resolve();
	#clipping = false;
	#closed = false;
	usedAt = Date.now();

	constructor(options: SessionBrowserOptions, watchers: ReadonlySet<Watcher>) {
		this.context = options.context;
		this.#send = options.send;
		this.#guard = options.guard;
		this.#holdMs = options.holdMs ?? HOLD_MS;
		this.#holdWaitMs = options.holdWaitMs ?? HOLD_WAIT_MS;
		this.#watchers = watchers;
	}

	get active(): Tab | undefined {
		return this.#active;
	}

	get size(): Size {
		return SIZES[this.#viewport];
	}

	state(): BrowserState {
		return {
			live: true,
			tabs: [...this.tabs.values()].map(({ id, url, title }) => ({
				id,
				url: url.slice(0, 2_000),
				title: title.slice(0, 200),
			})),
			active: this.#active?.id ?? null,
			loading: this.#active?.loading ?? false,
			problem: this.#active?.crashed === true ? "crashed" : (this.#active?.problem ?? null),
			viewport: this.#viewport,
			...this.size,
			control: this.#hold.kind,
		};
	}

	/** Tells every window the state, once for the changes of a moment. */
	changed(): void {
		if (this.#told || this.#closed) return;
		this.#told = true;
		setTimeout(() => {
			this.#told = false;
			if (this.#closed) return;
			const state = this.state();
			for (const watcher of this.#watchers) watcher.state(state);
		}, 30);
	}

	// Tabs.

	async open(): Promise<Tab> {
		if (this.tabs.size + this.#opening >= MAX_TABS)
			throw new Refused(`${MAX_TABS} tabs are open already; close one first`);
		this.#opening++;
		let targetId: string;
		try {
			// A window of its own: a tab behind another one would not be drawn.
			({ targetId } = await this.#send("Target.createTarget", {
				url: "about:blank",
				browserContextId: this.context,
				newWindow: true,
			}));
		} finally {
			this.#opening--;
		}
		// Its attach event came before the answer; its start may still be under way.
		const tab = [...this.tabs.values()].find((each) => each.target === targetId);
		if (tab === undefined) throw new Error("the tab closed");
		await this.#starting.get(tab);
		this.show(tab);
		return tab;
	}

	readonly #starting = new Map<Tab, Promise<void>>();

	/** A page of this context appeared, held still until it is followed: a tab opened here, or a page's popup. */
	attached(session: string, target: string): void {
		const popup = this.#opening === 0;
		const run = () => this.#send("Runtime.runIfWaitingForDebugger", {}, session).catch(() => {});
		if (popup && this.tabs.size >= MAX_TABS) {
			void this.#send("Target.closeTarget", { targetId: target }).catch(() => {});
			return;
		}
		const tab = new Tab({ id: `t${++this.#count}`, target, session }, this.#send, this.#guard, () => this.changed());
		this.tabs.set(tab.id, tab);
		// The page runs on while its last settings are made: a popup shares its opener's process, which waits with it.
		const started = tab.start(this.size, this.#viewport === "phone");
		void run();
		this.#starting.set(
			tab,
			started
				.catch(() => {})
				.then(() => {
					this.#starting.delete(tab);
					if (popup && this.tabs.has(tab.id)) this.show(tab);
				}),
		);
		this.changed();
	}

	event({ method, params, sessionId }: CdpEvent): void {
		for (const tab of this.tabs.values())
			if (sessionId !== undefined && tab.owns(sessionId)) {
				if (method === "Page.screencastFrame") this.#frame(tab, params);
				else tab.received(method, params, sessionId);
				return;
			}
	}

	/** The page of `target` closed. Whether tabs are left. */
	detached(target: string): boolean {
		for (const [id, tab] of this.tabs)
			if (tab.target === target) {
				this.tabs.delete(id);
				if (this.#cast?.tab === tab) this.#endCast(false);
				if (this.#active === tab) {
					this.#active = undefined;
					const next = [...this.tabs.values()].at(-1);
					if (next !== undefined) this.show(next);
				}
				this.changed();
			}
		return this.tabs.size > 0 || this.#opening > 0;
	}

	show(tab: Tab): void {
		if (this.#active !== tab) {
			this.#active = tab;
			void this.#send("Page.bringToFront", {}, tab.session).catch(() => {});
		}
		this.watch();
		this.changed();
	}

	async close(tab: Tab): Promise<void> {
		await this.#send("Target.closeTarget", { targetId: tab.target });
	}

	async resize(viewport: Viewport): Promise<void> {
		this.#viewport = viewport;
		for (const tab of this.tabs.values()) await tab.resize(this.size, viewport === "phone").catch(() => {});
		this.#endCast(true);
		this.watch();
		this.changed();
	}

	// The live view: frames of the shown tab while a window shows it. Chromium sends the next one only once the last is
	// acknowledged: after `FRAME_MS`, and once a window has drawn it. A slower window skips frames.

	/** The windows changed: starts, moves or ends the live view as they need it. */
	watch(): void {
		const seen = [...this.#watchers].some(({ visible }) => visible);
		if (!seen || this.#cast?.tab !== this.#active) this.#endCast(true);
		if (!seen || this.#active === undefined || this.#cast !== undefined || this.#clipping) return;
		const tab = this.#active;
		this.#cast = { tab, waiting: undefined, last: 0, timer: undefined };
		void this.#send(
			"Page.startScreencast",
			{ format: "jpeg", quality: FRAME_QUALITY, maxWidth: FRAME_WIDTH, maxHeight: FRAME_HEIGHT },
			tab.session,
		).catch(() => {});
	}

	/** A new window's first picture: a page that stands still sends no frame by itself. */
	async still(): Promise<Buffer | undefined> {
		const tab = this.#active;
		const data = tab === undefined ? undefined : await this.picture(tab).catch(() => undefined);
		return data === undefined ? undefined : Buffer.from(data, "base64");
	}

	/**
	 * A picture of `tab`, or of the part `clip` of it. For a part Chromium makes the page itself that small for a moment,
	 * which the live view would show: it ends before and starts anew after, with a picture of the whole page. One
	 * picture is taken at a time, so none is of a page made small for another.
	 */
	picture(tab: Tab, clip?: Box): Promise<string> {
		const taken = this.#pictured.then(async () => {
			if (clip === undefined) return tab.picture();
			this.#clipping = true;
			this.#endCast(true);
			try {
				return await tab.picture(clip);
			} finally {
				this.#clipping = false;
				this.watch();
			}
		});
		this.#pictured = taken.catch(() => {});
		return taken;
	}

	#frame(tab: Tab, { data, sessionId }: { readonly data: string; readonly sessionId: number }): void {
		const cast = this.#cast;
		if (cast?.tab !== tab) {
			void this.#send("Page.screencastFrameAck", { sessionId }, tab.session).catch(() => {});
			return;
		}
		const jpeg = Buffer.from(data, "base64");
		for (const watcher of this.#watchers) if (watcher.visible) watcher.frame(jpeg);
		cast.last = Date.now();
		cast.waiting = sessionId;
		this.drawn();
	}

	/** A window drew its frame, or a frame was just sent: asks for the next when it is time. */
	drawn(): void {
		const cast = this.#cast;
		if (cast?.waiting === undefined || cast.timer !== undefined) return;
		if (![...this.#watchers].some(({ visible, ready }) => visible && ready)) return;
		cast.timer = setTimeout(
			() => {
				cast.timer = undefined;
				const sessionId = cast.waiting;
				if (this.#cast !== cast || sessionId === undefined) return;
				cast.waiting = undefined;
				void this.#send("Page.screencastFrameAck", { sessionId }, cast.tab.session).catch(() => {});
			},
			Math.max(0, cast.last + FRAME_MS - Date.now()),
		);
	}

	#endCast(tell: boolean): void {
		const cast = this.#cast;
		if (cast === undefined) return;
		clearTimeout(cast.timer);
		this.#cast = undefined;
		if (tell) void this.#send("Page.stopScreencast", {}, cast.tab.session).catch(() => {});
	}

	// Who acts.

	/** A person clicked, typed or moved the page: agents wait. */
	personActs(): void {
		this.usedAt = Date.now();
		if (this.#hold.kind === "taken") return;
		const before = this.#hold.kind;
		this.#hold = { kind: "acting", until: Date.now() + this.#holdMs };
		this.#freeAfter(this.#holdMs);
		if (before === "free") this.changed();
	}

	control(taken: boolean): void {
		clearTimeout(this.#holdTimer);
		this.#hold = { kind: taken ? "taken" : "free" };
		this.changed();
	}

	/** Windows came or went: control nobody is left to give back ends after a while. */
	watchersChanged(): void {
		if (this.#hold.kind !== "taken") return;
		clearTimeout(this.#holdTimer);
		if (![...this.#watchers].some(({ acts }) => acts)) this.#freeAfter(LEFT_MS);
	}

	#freeAfter(ms: number): void {
		clearTimeout(this.#holdTimer);
		this.#holdTimer = setTimeout(() => this.control(false), ms);
	}

	/** Runs an agent's action once no person is acting. `free` throws when one began meanwhile: asked between its steps. */
	agentActs<T>(act: (free: () => void) => Promise<T>): Promise<T> {
		const run = this.#agents.then(async () => {
			this.usedAt = Date.now();
			const until = Date.now() + this.#holdWaitMs;
			while (this.#hold.kind !== "free" && Date.now() < until && !this.#closed) await pause(100);
			const free = () => {
				if (this.#closed) throw new Refused("this browser closed");
				if (this.#hold.kind !== "free") throw new Refused(HELD);
			};
			free();
			try {
				return await act(free);
			} finally {
				this.usedAt = Date.now();
			}
		});
		this.#agents = run.catch(() => {});
		return run;
	}

	// Pictures of what was picked, until the message with it is read.

	keepPicture(pick: string, jpeg: string): void {
		this.#pictures.set(pick, jpeg);
		if (this.#pictures.size > PICKS_MAX) this.#pictures.delete(this.#pictures.keys().next().value!);
	}

	pictureOf(pick: string): string | undefined {
		return this.#pictures.get(pick);
	}

	/** The part of `box` that shows, with a little around it. */
	clip(box: Box): Box | undefined {
		const [x, y] = [Math.max(0, box.x - 8), Math.max(0, box.y - 8)];
		const width = Math.min(this.size.width, box.x + box.width + 8) - x;
		const height = Math.min(this.size.height, box.y + box.height + 8) - y;
		return width < 1 || height < 1 ? undefined : { x, y, width, height };
	}

	/** Lets everything go: its context is closed, or the browser ended. */
	end(): void {
		this.#closed = true;
		this.#active = undefined;
		this.#endCast(false);
		clearTimeout(this.#holdTimer);
	}
}

const HELD =
	"a person is using this browser now, so nothing was done. Do something else, or wait and take a new snapshot before " +
	"you act: the page may have changed. If they took control, they give it back in the Browser pane";
