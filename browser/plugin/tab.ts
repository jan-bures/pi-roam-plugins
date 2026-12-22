// One tab: its state from the page's events, its log, and what can be done in it.
//
// A page is several documents: frames from other sites run on DevTools sessions of their own (`#frames`), whose
// coordinates start at the frame. Input goes to the page's own session, in the page's coordinates.

import { isWeb } from "./address-text.ts";
import { BLOCKED_HEADER, type Guard } from "./guard.ts";
import { CHOOSE, DESCRIBE, OPTIONS, SELECT_ALL } from "./in-page.ts";
import { keyEvents } from "./keys.ts";
import { LOG_LINES, TEXT_MAX } from "./limits.ts";
import type { Cdp } from "./pipe.ts";
import { type Frame, type NodeAt, snapshot } from "./snapshot.ts";

export type Send = (method: string, params?: object, session?: string) => Promise<Cdp>;

export type LogLine = { readonly kind: "log" | "warning" | "error" | "network"; readonly text: string };

/** Something asked of the page that can't be done, in words for the agent. */
export class Refused extends Error {}

export type Size = { readonly width: number; readonly height: number };
export type Box = Size & { readonly x: number; readonly y: number };
export type Described = { selector: string; tag: string; text: string; box: Box };

const SETTLE_MS = 10_000;
const EVALUATE_MS = 10_000;
/** After an action, how long a navigation it caused may take to begin. */
const REACT_MS = 150;

export class Tab {
	readonly id: string;
	readonly target: string;
	readonly session: string;
	url = "about:blank";
	title = "";
	loading = false;
	crashed = false;
	/** Why the last page did not open. */
	problem: "blocked" | "failed" | undefined;
	readonly log: LogLine[] = [];
	readonly #send: Send;
	readonly #guard: Guard;
	readonly #changed: () => void;
	/** The sessions of frames that have their own, by frame id. */
	readonly #frames = new Map<string, string>();
	readonly #requests = new Map<string, string>();
	readonly #refs = new Map<string, NodeAt>();
	readonly #refNames = new Map<string, string>();
	#refCount = 0;

	constructor(
		at: { readonly id: string; readonly target: string; readonly session: string },
		send: Send,
		guard: Guard,
		changed: () => void,
	) {
		this.id = at.id;
		this.target = at.target;
		this.session = at.session;
		this.#send = send;
		this.#guard = guard;
		this.#changed = changed;
	}

	/** Every DevTools session of the page: its own, then its frames'. */
	owns(session: string): boolean {
		return session === this.session || [...this.#frames.values()].includes(session);
	}

	/** Follows the page, before it runs. */
	async start(size: Size, phone: boolean): Promise<void> {
		await Promise.all([this.#follow(this.session), this.resize(size, phone)]);
		await this.#send("Page.setInterceptFileChooserDialog", { enabled: true }, this.session);
		// Its page behaves as the one in front, also while another tab shows.
		await this.#send("Emulation.setFocusEmulationEnabled", { enabled: true }, this.session);
	}

	async #follow(session: string): Promise<void> {
		await Promise.all([
			this.#send("Page.enable", {}, session),
			this.#send("Runtime.enable", {}, session),
			this.#send("Log.enable", {}, session),
			this.#send("DOM.enable", {}, session),
			this.#send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }, session),
			this.#send(
				"Target.setAutoAttach",
				{
					autoAttach: true,
					waitForDebuggerOnStart: false,
					flatten: true,
					filter: [{ type: "iframe" }, { exclude: true }],
				},
				session,
			),
		]);
	}

	async resize({ width, height }: Size, phone: boolean): Promise<void> {
		// A wheel turn outside the window's own area scrolls nothing, so the window is as large as the page.
		const { windowId } = await this.#send("Browser.getWindowForTarget", {}, this.session);
		await this.#send(
			"Browser.setWindowBounds",
			{ windowId, bounds: { width: width + 40, height: height + 200 } },
			this.session,
		);
		await this.#send(
			"Emulation.setDeviceMetricsOverride",
			{ width, height, deviceScaleFactor: phone ? 2 : 1, mobile: phone },
			this.session,
		);
		await this.#send("Emulation.setTouchEmulationEnabled", { enabled: phone }, this.session);
	}

	// What the page tells.

	received(method: string, params: Cdp, session: string): void {
		const own = session === this.session;
		switch (method) {
			case "Target.attachedToTarget":
				this.#frames.set(params.targetInfo.targetId, params.sessionId);
				void this.#follow(params.sessionId).catch(() => {});
				return;
			case "Target.detachedFromTarget":
				for (const [frame, held] of this.#frames) if (held === params.sessionId) this.#frames.delete(frame);
				return;
			case "Page.frameNavigated":
				if (own && params.frame.parentId === undefined) this.#navigated(params.frame);
				return;
			case "Page.navigatedWithinDocument":
				if (own && params.frameId === this.target) this.#set({ url: params.url });
				return;
			case "Page.frameStartedLoading":
				if (own && params.frameId === this.target) this.#set({ loading: true });
				return;
			case "Page.frameStoppedLoading":
				if (own && params.frameId === this.target) {
					this.#set({ loading: false });
					void this.#readTitle();
				}
				return;
			case "Page.javascriptDialogOpening":
				// Nobody sees a dialog here, and the page stands still until it is answered.
				this.#note(
					"log",
					`${params.type} dialog, ${params.type === "alert" ? "closed" : params.type === "beforeunload" ? "left" : "answered with Cancel"}: ${params.message}`,
				);
				void this.#send(
					"Page.handleJavaScriptDialog",
					{ accept: params.type === "alert" || params.type === "beforeunload" },
					session,
				).catch(() => {});
				return;
			case "Inspector.targetCrashed":
				this.#set({ crashed: true, loading: false });
				return;
			case "Runtime.consoleAPICalled":
				this.#note(kindOf(params.type), params.args.map(argument).join(" "));
				return;
			case "Runtime.exceptionThrown":
				this.#note("error", params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
				return;
			case "Log.entryAdded":
				// The network's own are below, with their addresses.
				if (params.entry.source !== "network") this.#note(kindOf(params.entry.level), params.entry.text);
				return;
			case "Network.requestWillBeSent":
				if (this.#requests.size > 1_000) this.#requests.clear();
				this.#requests.set(params.requestId, `${params.request.method} ${params.request.url}`);
				return;
			case "Network.responseReceived": {
				const { status, url, headers } = params.response;
				const blocked = Object.keys(headers).some((name) => name.toLowerCase() === BLOCKED_HEADER);
				if (own && blocked && params.type === "Document" && params.frameId === this.target)
					this.#set({ problem: "blocked" });
				if (status >= 400) this.#note("network", `${blocked ? "blocked by Pi" : status} ${url}`);
				return;
			}
			case "Network.loadingFailed": {
				const request = this.#requests.get(params.requestId);
				this.#requests.delete(params.requestId);
				if (!params.canceled) this.#note("network", `${params.errorText} ${request ?? ""}`);
				return;
			}
			case "Network.loadingFinished":
				this.#requests.delete(params.requestId);
				return;
		}
	}

	titled(title: string): void {
		if (title !== this.title) this.#set({ title });
	}

	#navigated(frame: Cdp): void {
		this.#refs.clear();
		this.#refNames.clear();
		this.crashed = false;
		const unreachable: string | undefined = frame.unreachableUrl;
		const url: string = unreachable ?? frame.url + (frame.urlFragment ?? "");
		if (unreachable !== undefined)
			this.problem = isWeb(unreachable) && this.#guard.refused(unreachable) ? "blocked" : "failed";
		else if (this.problem === "failed" || !isWeb(url) || !this.#guard.refused(url)) this.problem = undefined;
		this.#set({ url });
		// Chromium keeps pages off file: and chrome: themselves; what still gets here (blob:, data:) is left at once.
		if (unreachable === undefined && !isWeb(url) && url !== "about:blank" && url !== "") {
			this.#note("error", `left ${url.slice(0, 100)}: only http and https pages open here`);
			this.#set({ problem: "blocked" });
			void this.#send("Page.navigate", { url: "about:blank" }, this.session).catch(() => {});
		}
	}

	#set(change: {
		url?: string;
		title?: string;
		loading?: boolean;
		crashed?: boolean;
		problem?: Tab["problem"];
	}): void {
		Object.assign(this, change);
		this.#changed();
	}

	#note(kind: LogLine["kind"], text: string): void {
		this.log.push({ kind, text: text.slice(0, 1_000) });
		if (this.log.length > LOG_LINES) this.log.shift();
	}

	// Moving.

	/** Opens `url` (`addressOf`'s answer), refused here already where it can be told before the request. */
	async go(url: string): Promise<void> {
		if (url !== "about:blank") {
			const { hostname, port, protocol } = new URL(url);
			const checked = await this.#guard.check(hostname, Number(port || (protocol === "https:" ? 443 : 80)));
			if (!checked.ok && checked.why !== "unknown") throw new Refused(blockedText(checked.why));
		}
		this.problem = undefined;
		this.#set({ loading: true });
		// Answers once the server did; a page that never answers is the caller's to stop waiting for.
		const answer = await this.#send("Page.navigate", { url }, this.session);
		if (answer.errorText !== undefined && answer.errorText !== "net::ERR_ABORTED") this.#set({ loading: false });
	}

	async step(by: -1 | 1): Promise<boolean> {
		const { currentIndex, entries } = await this.#send("Page.getNavigationHistory", {}, this.session);
		const entry = entries[currentIndex + by];
		if (entry === undefined) return false;
		await this.#send("Page.navigateToHistoryEntry", { entryId: entry.id }, this.session);
		return true;
	}

	async reload(): Promise<void> {
		await this.#send("Page.reload", {}, this.session);
	}

	async stop(): Promise<void> {
		await this.#send("Page.stopLoading", {}, this.session);
	}

	/** Waits until a navigation under way, or one an action just caused, has loaded, for a while at most. */
	async settle(): Promise<void> {
		await pause(REACT_MS);
		const until = Date.now() + SETTLE_MS;
		while (this.loading && Date.now() < until) await pause(50);
		// A page too busy to say its title keeps the last.
		await Promise.race([this.#readTitle(), pause(500)]);
	}

	/** Chromium tells a new title late, and not always: read from the page once it loaded. */
	async #readTitle(): Promise<void> {
		const answer = await this.#send(
			"Runtime.evaluate",
			{ expression: "document.title", returnByValue: true },
			this.session,
		).catch(() => undefined);
		if (typeof answer?.result.value === "string") this.titled(answer.result.value);
	}

	// Looking.

	snapshot(): Promise<{ text: string; cut: boolean }> {
		this.#alive();
		return snapshot(
			{
				send: (method, params, session) => this.#send(method, params, session),
				call: (at, source) => this.#call(at, source),
				refOf: (at) => this.#refOf(at),
				frameIn: (at) => this.#frameIn(at),
			},
			{ session: this.session, frame: this.target },
			TEXT_MAX,
		);
	}

	async picture(clip?: Box): Promise<string> {
		this.#alive();
		const { data } = await this.#send(
			"Page.captureScreenshot",
			{ format: "jpeg", quality: 70, ...(clip === undefined ? {} : { clip: { ...clip, scale: 1 } }) },
			this.session,
		);
		return data;
	}

	/** The box of `ref` in the page's coordinates, scrolled into view. */
	async boxOf(ref: string): Promise<Box> {
		return this.#boxAt(this.#at(ref));
	}

	async evaluate(expression: string): Promise<string> {
		this.#alive();
		const timeout = pause(EVALUATE_MS + 500).then(() => {
			throw new Refused("the script did not finish in 10 seconds");
		});
		const answer = await Promise.race([
			this.#send(
				"Runtime.evaluate",
				{ expression, returnByValue: true, awaitPromise: true, replMode: true, timeout: EVALUATE_MS },
				this.session,
			),
			timeout,
		]);
		if (answer.exceptionDetails !== undefined)
			throw new Refused(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
		const { value, description } = answer.result;
		return value === undefined
			? (description ?? "undefined")
			: typeof value === "string"
				? value
				: JSON.stringify(value);
	}

	/** Whether the page shows `text` now, in its own document. */
	async shows(text: string): Promise<boolean> {
		const answer = await this.#send(
			"Runtime.evaluate",
			{
				expression: `!!document.body && document.body.innerText.includes(${JSON.stringify(text)})`,
				returnByValue: true,
			},
			this.session,
		);
		return answer.result.value === true;
	}

	// Acting.

	async click(ref: string, double: boolean, free: () => void): Promise<void> {
		const box = await this.boxOf(ref);
		free();
		const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		await this.mouse({ type: "mouseMoved", ...point });
		for (const clickCount of double ? [1, 2] : [1])
			for (const type of ["mousePressed", "mouseReleased"])
				await this.mouse({ type, ...point, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount });
	}

	async type(ref: string, text: string, append: boolean, free: () => void): Promise<void> {
		const at = this.#at(ref);
		await this.#boxAt(at);
		free();
		if (append) await this.#send("DOM.focus", { backendNodeId: at.node }, at.session);
		else await this.#call(at, SELECT_ALL);
		if (text === "") await this.press("Delete");
		else await this.#send("Input.insertText", { text }, this.session);
	}

	async press(name: string): Promise<void> {
		const events = keyEvents(name);
		if (events === undefined)
			throw new Refused(`${name.slice(0, 40)} is no key name; use Enter, Tab, ArrowDown, a, Control+a`);
		for (const event of events) await this.key(event);
	}

	async choose(ref: string, wanted: readonly (string | number)[]): Promise<string[]> {
		const chosen = await this.#call(this.#at(ref), CHOOSE, [wanted]);
		if (chosen === null) throw new Refused("that is no drop-down with those options; take a new snapshot");
		return chosen;
	}

	async scroll(dx: number, dy: number, size: Size, ref: string | undefined): Promise<void> {
		const box = ref === undefined ? { x: 0, y: 0, ...size } : await this.boxOf(ref);
		const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		await this.mouse({ type: "mouseWheel", ...point, deltaX: dx, deltaY: dy });
	}

	mouse(event: object): Promise<Cdp> {
		return this.#send("Input.dispatchMouseEvent", event, this.session);
	}

	key(event: object): Promise<Cdp> {
		return this.#send("Input.dispatchKeyEvent", event, this.session);
	}

	text(text: string): Promise<Cdp> {
		return this.#send("Input.insertText", { text }, this.session);
	}

	// By place: what a person points at.

	async #under(x: number, y: number): Promise<NodeAt> {
		const { backendNodeId, frameId } = await this.#send(
			"DOM.getNodeForLocation",
			{ x: Math.round(x), y: Math.round(y), ignorePointerEventsNone: false },
			this.session,
		);
		return { session: this.session, frame: frameId, node: backendNodeId };
	}

	async describe(x: number, y: number): Promise<Described> {
		return this.#call(await this.#under(x, y), DESCRIBE);
	}

	/** The drop-down at a point: the live view can't show its list, so the pane draws one. */
	async optionsAt(
		x: number,
		y: number,
	): Promise<{ at: NodeAt; options: { label: string; chosen: boolean; off: boolean }[] } | undefined> {
		const at = await this.#under(x, y).catch(() => undefined);
		const options = at === undefined ? null : await this.#call(at, OPTIONS).catch(() => null);
		return options === null ? undefined : { at: at!, options };
	}

	async chooseAt(at: NodeAt, index: number): Promise<void> {
		await this.#call(at, CHOOSE, [[index]]);
	}

	// Nodes.

	#alive(): void {
		if (this.crashed) throw new Refused("this page crashed; navigate or reload it");
	}

	#refOf(at: NodeAt): string {
		const key = `${at.session} ${at.node}`;
		let ref = this.#refNames.get(key);
		if (ref === undefined) {
			ref = `e${++this.#refCount}`;
			this.#refNames.set(key, ref);
			this.#refs.set(ref, at);
		}
		return ref;
	}

	#at(ref: string): NodeAt {
		this.#alive();
		const at = this.#refs.get(ref);
		if (at === undefined) throw new Refused(`there is no ${ref.slice(0, 20)} on this page now; take a new snapshot`);
		return at;
	}

	/** Runs `source` on a node, out of reach of the page's scripts. */
	async #call(at: NodeAt, source: string, args: readonly unknown[] = []): Promise<Cdp> {
		const { executionContextId } = await this.#send(
			"Page.createIsolatedWorld",
			{ frameId: at.frame, worldName: "pi-browser" },
			at.session,
		);
		const { object } = await this.#send(
			"DOM.resolveNode",
			{ backendNodeId: at.node, executionContextId },
			at.session,
		);
		const answer = await this.#send(
			"Runtime.callFunctionOn",
			{
				objectId: object.objectId,
				functionDeclaration: source,
				arguments: args.map((value) => ({ value })),
				returnByValue: true,
			},
			at.session,
		);
		void this.#send("Runtime.releaseObject", { objectId: object.objectId }, at.session).catch(() => {});
		if (answer.exceptionDetails !== undefined) throw new Error("the page could not be read");
		return answer.result.value;
	}

	async #frameIn(at: NodeAt): Promise<Frame | undefined> {
		const { node } = await this.#send("DOM.describeNode", { backendNodeId: at.node }, at.session);
		if (node.frameId === undefined) return undefined;
		return { session: this.#frames.get(node.frameId) ?? at.session, frame: node.frameId };
	}

	async #boxAt(at: NodeAt): Promise<Box> {
		try {
			await this.#send("DOM.scrollIntoViewIfNeeded", { backendNodeId: at.node }, at.session);
			const { quads } = await this.#send("DOM.getContentQuads", { backendNodeId: at.node }, at.session);
			const box = boxOfQuad(quads[0]);
			const offset = await this.#offsetOf(at.session);
			return { ...box, x: box.x + offset.x, y: box.y + offset.y };
		} catch {
			throw new Refused("that element is gone or not visible; take a new snapshot");
		}
	}

	/** Where the frame that `session` shows starts in the page. */
	async #offsetOf(session: string): Promise<{ x: number; y: number }> {
		if (session === this.session) return { x: 0, y: 0 };
		const frameId = [...this.#frames].find(([, held]) => held === session)?.[0];
		// The frame's element is in the session of the page around it, which only that session knows.
		for (const around of [this.session, ...this.#frames.values()]) {
			if (around === session) continue;
			const owner = await this.#send("DOM.getFrameOwner", { frameId }, around).catch(() => undefined);
			if (owner === undefined) continue;
			const { model } = await this.#send("DOM.getBoxModel", { backendNodeId: owner.backendNodeId }, around);
			const outer = await this.#offsetOf(around);
			return { x: outer.x + model.content[0], y: outer.y + model.content[1] };
		}
		throw new Error("the frame is gone");
	}
}

export function blockedText(why: "pi" | "metadata" | "unknown"): string {
	return why === "pi"
		? "this browser doesn't open Pi's own address"
		: "this browser doesn't open link-local and cloud metadata addresses";
}

function boxOfQuad(quad: readonly number[]): Box {
	const xs = [quad[0]!, quad[2]!, quad[4]!, quad[6]!];
	const ys = [quad[1]!, quad[3]!, quad[5]!, quad[7]!];
	const [x, y] = [Math.min(...xs), Math.min(...ys)];
	return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function kindOf(type: string): LogLine["kind"] {
	return type === "error" || type === "assert" ? "error" : type === "warning" ? "warning" : "log";
}

function argument(value: Cdp): string {
	return value.value !== undefined
		? typeof value.value === "string"
			? value.value
			: JSON.stringify(value.value)
		: (value.description ?? value.unserializableValue ?? value.type);
}

export function pause(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
