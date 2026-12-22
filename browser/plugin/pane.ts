// One pane showing a session's browser, on the server's end of its socket (`wire.ts`): it gets the state and the
// pictures, and does what its person does. A person who may only watch gets the same, and everything they send but
// what paces their own pictures is dropped.

import { randomUUID } from "node:crypto";
import { checkValue } from "@earendil-works/pi-roam/v1";
import type { WebSocketHandle } from "@earendil-works/pi-roam/v1/server";
import { addressOf } from "./address-text.ts";
import type { PickSubject } from "./contract.ts";
import type { BrowserHost } from "./host.ts";
import { eventOf } from "./input.ts";
import type { SessionBrowser, Watcher } from "./session-browser.ts";
import type { NodeAt } from "./snapshot.ts";
import { Refused, type Tab } from "./tab.ts";
import { type BrowserState, PaneMessage, PING_MS, type ServerMessage } from "./wire.ts";

/** Messages waiting to be done at most: a page that sends faster loses them. */
const WAITING_MAX = 500;

export class Pane implements Watcher {
	readonly acts: boolean;
	visible = false;
	readonly #socket: WebSocketHandle;
	readonly #host: BrowserHost;
	readonly #session: string;
	readonly #unwatch: () => void;
	readonly #ping: ReturnType<typeof setInterval>;
	/** Whether the last picture sent was drawn, and the newest that waits for it. */
	#drawing = false;
	#next: Buffer | undefined;
	/** What the person does, one after another. */
	#turn: Promise<void> = Promise.resolve();
	#waiting = 0;
	#list: { readonly tab: Tab; readonly at: NodeAt } | undefined;

	constructor(socket: WebSocketHandle, host: BrowserHost, session: string, acts: boolean) {
		this.#socket = socket;
		this.#host = host;
		this.#session = session;
		this.acts = acts;
		this.#unwatch = host.watch(session, this);
		this.#ping = setInterval(() => this.#send({ type: "ping" }), PING_MS);
		socket.on("message", (data: Buffer, binary: boolean) => this.#received(String(data), binary));
		socket.once("close", () => this.#end());
		this.state(host.state(session));
	}

	get ready(): boolean {
		return !this.#drawing;
	}

	state(state: BrowserState): void {
		this.#send({ type: "state", state, acts: this.acts });
	}

	frame(jpeg: Buffer): void {
		if (this.#drawing) {
			this.#next = jpeg;
			return;
		}
		if (!this.#open) return;
		this.#drawing = true;
		this.#socket.send(jpeg, { binary: true });
	}

	get #open(): boolean {
		return this.#socket.readyState === this.#socket.OPEN;
	}

	get #browser(): SessionBrowser | undefined {
		return this.#host.find(this.#session);
	}

	#end(): void {
		this.visible = false;
		clearInterval(this.#ping);
		this.#unwatch();
	}

	#send(message: ServerMessage): void {
		if (this.#open) this.#socket.send(JSON.stringify(message));
	}

	#refused({ message }: Refused): void {
		this.#send({ type: "refused", why: `${message[0]?.toUpperCase()}${message.slice(1)}.`.replace(/\.\.$/, ".") });
	}

	#received(text: string, binary: boolean): void {
		// A socket that began to close carries no access any more: what was on its way is not done.
		if (binary || !this.#open) return;
		let parsed: unknown;
		try {
			parsed = JSON.parse(text);
		} catch {
			return;
		}
		if (checkValue(PaneMessage, parsed) !== undefined) return;
		const message = parsed as PaneMessage;
		if (message.type === "visible") this.#seen(message.on);
		else if (message.type === "drawn") this.#drawn();
		else if (this.acts && this.#waiting < WAITING_MAX) this.#queue(message);
	}

	#queue(message: PaneMessage): void {
		this.#waiting++;
		this.#turn = this.#turn
			.then(() => this.#do(message))
			.catch((error: unknown) => {
				// A page that went away meanwhile is no news: the state says so.
				if (error instanceof Refused) this.#refused(error);
			})
			.finally(() => {
				this.#waiting--;
			});
	}

	#seen(on: boolean): void {
		this.visible = on;
		const browser = this.#browser;
		if (!on) this.#next = undefined;
		browser?.watch();
		if (on)
			void browser?.still().then((jpeg) => {
				if (jpeg !== undefined && this.visible) this.frame(jpeg);
			});
	}

	#drawn(): void {
		this.#drawing = false;
		const next = this.#next;
		this.#next = undefined;
		if (next !== undefined && this.visible) this.frame(next);
		else this.#browser?.drawn();
	}

	async #do(message: PaneMessage): Promise<void> {
		if (message.type === "open" || (message.type === "go" && this.#browser?.active === undefined)) {
			const url = message.url === undefined ? undefined : typedAddress(message.url);
			const { browser, tab } = await this.#host.tab(this.#session);
			browser.personActs();
			// Not waited for: a slow page must not hold the person's next click.
			if (url !== undefined) this.#going(tab.go(url));
			return;
		}
		const browser = this.#browser;
		if (browser === undefined) return;
		if (message.type === "control") return browser.control(message.take);
		const tab = browser.active;
		// Pointing at something, and moving over it, takes nothing from the agents.
		if (message.type !== "probe" && !(message.type === "mouse" && message.kind === "move" && !message.held))
			browser.personActs();
		switch (message.type) {
			case "show": {
				const shown = browser.tabs.get(message.tab);
				if (shown !== undefined) browser.show(shown);
				return;
			}
			case "close": {
				const closed = browser.tabs.get(message.tab);
				if (closed !== undefined) await browser.close(closed);
				return;
			}
			case "viewport":
				return browser.resize(message.viewport);
		}
		if (tab === undefined) return;
		const at =
			"x" in message ? { x: message.x * browser.size.width, y: message.y * browser.size.height } : { x: 0, y: 0 };
		switch (message.type) {
			case "go":
				return this.#going(tab.go(typedAddress(message.url)));
			case "move":
				if (message.to === "reload") this.#going(tab.reload());
				else if (message.to === "stop") await tab.stop();
				else await tab.step(message.to === "back" ? -1 : 1);
				return;
			case "mouse": {
				if (message.kind === "down" && (message.button ?? "left") === "left") {
					const list = await tab.optionsAt(at.x, at.y);
					this.#list = list === undefined ? undefined : { tab, at: list.at };
					if (list !== undefined) return this.#send({ type: "options", options: list.options });
				}
				// Not waited for: a page's own dialog or a stuck script holds the answer back.
				void tab.mouse(eventOf(message, at)).catch(() => {});
				return;
			}
			case "key":
				void tab.key(eventOf(message, at)).catch(() => {});
				return;
			case "text":
				void tab.text(message.text).catch(() => {});
				return;
			case "choose":
				if (this.#list?.tab === tab) await tab.chooseAt(this.#list.at, message.index);
				this.#list = undefined;
				return;
			case "probe": {
				const { box } = await tab.describe(at.x, at.y);
				return this.#send({ type: "probed", box });
			}
			case "pick": {
				const { selector, tag, text, box } = await tab.describe(at.x, at.y);
				return this.#picked(browser, tab, { what: "element", selector, tag, text, box }, browser.clip(box));
			}
			case "shot":
				return this.#picked(browser, tab, { what: "page" }, undefined);
		}
	}

	#going(work: Promise<void>): void {
		work.catch((error: unknown) => {
			if (error instanceof Refused) this.#refused(error);
		});
	}

	async #picked(
		browser: SessionBrowser,
		tab: Tab,
		what: Omit<PickSubject, "pick" | "url">,
		clip: { x: number; y: number; width: number; height: number } | undefined,
	): Promise<void> {
		const pick = randomUUID();
		if (what.what === "page" || clip !== undefined) browser.keepPicture(pick, await browser.picture(tab, clip));
		this.#send({ type: "picked", pick: { pick, url: tab.url.slice(0, 2_000), ...what } });
	}
}

function typedAddress(text: string): string {
	const url = addressOf(text);
	if (url === undefined) throw new Refused("That is no web address.");
	return url;
}
