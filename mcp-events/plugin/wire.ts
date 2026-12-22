import { Buffer } from "node:buffer";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { McpClient } from "@earendil-works/pi-roam/v1/server";

export type EventDefinition = {
	name: string;
	description?: string;
	delivery: string[];
	inputSchema?: JsonValue;
	payloadSchema?: JsonValue;
};

export type Frame =
	| { kind: "position"; cursor: string | null; truncated: boolean }
	| { kind: "event"; cursor: string | null; eventId: string; data: unknown; timestamp: string };

const timeoutMs = 15_000;

// The stateless transport currently mirrors names for tools, prompts and resources only.
// Route just the stream request, never discovery or token refreshes.
export async function eventFetch(url: string | URL, init?: RequestInit): Promise<Response> {
	if (typeof init?.body === "string") {
		const headers = new Headers(init.headers);
		if (headers.get("Mcp-Method") === "events/stream") {
			const name: string = JSON.parse(init.body).params.name;
			const plain = /^[ -~]+$/.test(name) && name.trim() === name && !/^=\?base64\?.*\?=$/.test(name);
			headers.set("Mcp-Name", plain ? name : `=?base64?${Buffer.from(name).toString("base64")}?=`);
			return fetch(url, { ...init, headers });
		}
	}
	return fetch(url, init);
}

function record(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an MCP events object");
	return value as Record<string, unknown>;
}

function field(value: unknown): string {
	if (typeof value !== "string") throw new Error("Expected an MCP events string");
	return value;
}

export async function discover(client: McpClient, signal: AbortSignal): Promise<EventDefinition[]> {
	const events: EventDefinition[] = [];
	const seen = new Set<string>();
	let cursor: string | undefined;
	for (;;) {
		const page = record(
			await client.request("events/list", cursor === undefined ? {} : { cursor }, { signal, timeoutMs }),
		);
		if (!Array.isArray(page.events)) throw new Error("Invalid events/list response");
		for (const item of page.events) {
			const event = record(item);
			if (!Array.isArray(event.delivery)) throw new Error("Missing event delivery modes");
			events.push({
				name: field(event.name),
				...(event.description === undefined ? {} : { description: field(event.description) }),
				delivery: event.delivery.map(field),
				...(event.inputSchema === undefined ? {} : { inputSchema: event.inputSchema as JsonValue }),
				...(event.payloadSchema === undefined ? {} : { payloadSchema: event.payloadSchema as JsonValue }),
			});
		}
		if (page.nextCursor == null) return events;
		cursor = field(page.nextCursor);
		if (seen.has(cursor) || seen.size >= 100) throw new Error("Invalid events/list pagination");
		seen.add(cursor);
	}
}

// One exclusive, already-connected client per stream. The caller owns retry and durable cursors.
export async function stream(
	client: McpClient,
	input: { name: string; arguments: Record<string, unknown>; cursor?: string | null },
	signal: AbortSignal,
	receive: (frame: Frame) => Promise<void>,
): Promise<void> {
	const stop = new AbortController();
	const cancelled = AbortSignal.any([signal, stop.signal]);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let idleMs = timeoutMs;
	let active = false;
	let pending = 0;
	let tail = Promise.resolve();
	let failed = false;
	function watch() {
		clearTimeout(timer);
		timer = setTimeout(() => stop.abort(new Error("MCP event stream timed out")), idleMs);
	}
	function parse(method: string, params: unknown): Frame {
		if (method === "terminated" || method === "error") throw new Error(`MCP event stream reported ${method}`);
		const p = record(params);
		const cursor = p.cursor == null ? null : field(p.cursor);
		if (method === "active") {
			const ms = p.heartbeatMs;
			if (
				typeof ms !== "number" ||
				!Number.isSafeInteger(ms) ||
				ms < 1 ||
				ms > 300_000 ||
				typeof p.truncated !== "boolean" ||
				p.cursor === undefined
			)
				throw new Error("Invalid event stream activation");
			idleMs = 2 * ms + 5000;
			active = true;
			// A second activation with truncated=true is a gap, not a duplicate handshake.
			return { kind: "position", cursor, truncated: p.truncated };
		}
		if (!active) throw new Error("Event stream was not activated");
		if (method === "heartbeat" && p.cursor !== undefined) return { kind: "position", cursor, truncated: false };
		if (method !== "event" || p.name !== input.name || p.data === undefined)
			throw new Error("Invalid event stream notification");
		const eventId = field(p.eventId),
			timestamp = field(p.timestamp);
		if (!eventId || eventId.length > 2048 || timestamp.length > 128) throw new Error("Invalid event metadata");
		return { kind: "event", cursor, eventId, timestamp, data: p.data };
	}
	const off = ["active", "event", "heartbeat", "error", "terminated"].map((method) =>
		client.onNotification(`notifications/events/${method}`, (params) => {
			if (cancelled.aborted) return;
			try {
				// Notification callbacks are synchronous. Bound the backlog and never acknowledge
				// a later cursor until its predecessors have been processed successfully.
				if (pending >= 256) throw new Error("MCP event receiver fell behind");
				const frame = parse(method, params);
				watch();
				pending++;
				tail = tail
					.then(async () => {
						if (!failed && !signal.aborted) await receive(frame);
						pending--;
					})
					.catch((error) => {
						failed = true;
						stop.abort(error);
					});
			} catch (error) {
				stop.abort(error);
			}
		}),
	);
	watch();
	try {
		await client.request(
			"events/stream",
			{ name: input.name, arguments: input.arguments, cursor: input.cursor, heartbeatMs: timeoutMs },
			{ signal: cancelled, timeoutMs: Infinity },
		);
		if (!active) throw new Error("Event stream ended before activation");
	} finally {
		clearTimeout(timer);
		for (const unsubscribe of off) unsubscribe();
		await tail;
		cancelled.throwIfAborted();
	}
}
