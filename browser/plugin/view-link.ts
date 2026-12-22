// The page's end of the live view's socket (`wire.ts`), kept connected with a fresh address per attempt. A socket
// silent for three of the server's pings is replaced.

import {
	type Context,
	isChordError,
	keepConnected,
	type LoopEnvironment,
	type LoopLink,
	type SocketEvents,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { Action } from "@earendil-works/pi-roam/v1/web";
import { CLOSE_FORBIDDEN, type PaneMessage, PING_MS, type ServerMessage } from "./wire.ts";

export type LinkEvents = {
	readonly onPicture: (jpeg: ArrayBuffer) => void;
	readonly onMessage: (message: ServerMessage) => void;
	readonly onOpened: () => void;
	/** The person may not see it: no socket is opened again. */
	readonly onRefused: () => void;
};

const FINAL: ReadonlySet<string> = new Set(["forbidden", "gone", "invalid"]);

export class ViewLink {
	readonly #attach: (context: Context) => Promise<{ readonly url: string }>;
	readonly #runOf: () => Action["overlap"];
	readonly #events: LinkEvents;
	readonly #loop: { stop(): void };
	#socket: WebSocket | undefined;
	#final = false;

	constructor(
		attach: (context: Context) => Promise<{ readonly url: string }>,
		runOf: () => Action["overlap"],
		events: LinkEvents,
	) {
		this.#attach = attach;
		this.#runOf = runOf;
		this.#events = events;
		this.#loop = keepConnected({
			open: (socketEvents) => this.#open(socketEvents),
			onState: () => {},
			canRetry: async () => !this.#final,
			environment: ENVIRONMENT,
		});
	}

	send(message: PaneMessage): void {
		if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
	}

	stop(): void {
		this.#loop.stop();
	}

	#open(events: SocketEvents): LoopLink {
		const listeners: (() => void)[] = [];
		const abort = new AbortController();
		let socket: WebSocket | undefined;
		let silence: ReturnType<typeof setTimeout> | undefined;
		const end = () => {
			if (abort.signal.aborted) return;
			abort.abort();
			clearTimeout(silence);
			socket?.close();
			if (this.#socket === socket) this.#socket = undefined;
			for (const listener of listeners) listener();
		};
		const refused = () => {
			this.#final = true;
			this.#events.onRefused();
		};
		const heard = () => {
			events.received();
			clearTimeout(silence);
			silence = setTimeout(end, 3 * PING_MS);
		};
		void this.#runOf()(async (ctx) => {
			try {
				return (await this.#attach(withAbortSignal(abort.signal, ctx))).url;
			} catch (error) {
				if (isChordError(error) && FINAL.has(error.code)) return undefined;
				throw error;
			}
		}).then((asked) => {
			if (abort.signal.aborted) return;
			if (asked.kind === "failed" || asked.value === undefined) {
				if (asked.kind !== "failed") refused();
				end();
				return;
			}
			socket = new WebSocket(new URL(asked.value, location.href.replace(/^http/, "ws")).href.replace(/^http/, "ws"));
			socket.binaryType = "arraybuffer";
			socket.onopen = () => {
				if (abort.signal.aborted) return;
				this.#socket = socket;
				events.opened();
				heard();
				this.#events.onOpened();
			};
			socket.onmessage = ({ data }) => {
				if (abort.signal.aborted) return;
				heard();
				if (data instanceof ArrayBuffer) this.#events.onPicture(data);
				// The server's own messages.
				else this.#events.onMessage(JSON.parse(String(data)) as ServerMessage);
			};
			socket.onclose = ({ code }) => {
				if (abort.signal.aborted) return;
				if (code === CLOSE_FORBIDDEN) refused();
				end();
			};
		});
		return {
			onClose: (listener) => {
				if (abort.signal.aborted) listener();
				else listeners.push(listener);
			},
			close: end,
		};
	}
}

/** The clock, and the moments that mean the page may have been away. */
const ENVIRONMENT: LoopEnvironment = {
	now: () => Date.now(),
	after: (ms, callback) => {
		const timer = setTimeout(callback, ms);
		return () => clearTimeout(timer);
	},
	online: () => navigator.onLine,
	onWake: (listener) => {
		const visible = () => {
			if (document.visibilityState === "visible") listener();
		};
		window.addEventListener("online", listener);
		window.addEventListener("pageshow", listener);
		document.addEventListener("visibilitychange", visible);
		return () => {
			window.removeEventListener("online", listener);
			window.removeEventListener("pageshow", listener);
			document.removeEventListener("visibilitychange", visible);
		};
	},
};
