// The DevTools protocol over the browser's inherited pipe (`--remote-debugging-pipe`): JSON messages ended by a NUL.
// No port is opened, so only this process drives the browser, and the browser ends itself once the pipe closes.

import type { Readable, Writable } from "node:stream";

/** A DevTools value: the protocol is not typed here, each caller reads the few fields it needs. */
// biome-ignore lint/suspicious/noExplicitAny: the protocol's messages, described nowhere this plugin could import.
export type Cdp = any;

export type CdpEvent = { readonly method: string; readonly params: Cdp; readonly sessionId?: string };

type Waiting = { readonly resolve: (value: Cdp) => void; readonly reject: (error: Error) => void };

export class Pipe {
	readonly #out: Writable;
	readonly #waiting = new Map<number, Waiting & { readonly session: string | undefined }>();
	readonly #onEvent: (event: CdpEvent) => void;
	#next = 0;
	#closed = false;

	constructor(out: Writable, input: Readable, onEvent: (event: CdpEvent) => void) {
		this.#out = out;
		this.#onEvent = onEvent;
		let parts: Buffer[] = [];
		input.on("data", (chunk: Buffer) => {
			let from = 0;
			for (let end = chunk.indexOf(0, from); end !== -1; end = chunk.indexOf(0, from)) {
				parts.push(chunk.subarray(from, end));
				this.#received(Buffer.concat(parts).toString("utf8"));
				parts = [];
				from = end + 1;
			}
			if (from < chunk.length) parts.push(chunk.subarray(from));
		});
		input.on("close", () => this.close());
		// A write after the browser died: its close says so.
		input.on("error", () => {});
		out.on("error", () => {});
	}

	send(method: string, params: object = {}, sessionId?: string): Promise<Cdp> {
		if (this.#closed) return Promise.reject(new Error("the browser is closed"));
		const id = ++this.#next;
		return new Promise((resolve, reject) => {
			this.#waiting.set(id, { resolve, reject, session: sessionId });
			this.#out.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
		});
	}

	/** Fails what still waits on `sessionId`: a page that is gone answers nothing. */
	drop(sessionId: string): void {
		for (const [id, waiting] of this.#waiting)
			if (waiting.session === sessionId) {
				this.#waiting.delete(id);
				waiting.reject(new Error("the page is gone"));
			}
	}

	close(): void {
		this.#closed = true;
		for (const { reject } of this.#waiting.values()) reject(new Error("the browser is closed"));
		this.#waiting.clear();
	}

	#received(text: string): void {
		const message = JSON.parse(text) as Cdp;
		if (message.id === undefined) {
			this.#onEvent(message);
			return;
		}
		const waiting = this.#waiting.get(message.id);
		this.#waiting.delete(message.id);
		if (message.error) waiting?.reject(new Error(message.error.message));
		else waiting?.resolve(message.result);
	}
}
