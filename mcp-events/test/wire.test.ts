import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { type TestContext, test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { McpClient, StreamableHttpTransport } from "@earendil-works/pi-roam/v1/server";
import { discover, eventFetch, type Frame, stream } from "../plugin/wire.ts";

const protocol = "2026-07-28";
const input = { name: "café", arguments: { topic: "news" }, cursor: "saved" };
const active = { cursor: null, truncated: false, heartbeatMs: 1000 };
const event = {
	name: input.name,
	eventId: "item",
	timestamp: "2026-09-01T00:00:00Z",
	cursor: "new",
	data: { text: "story" },
};
type Send = (method: string, params: unknown) => void;
async function fixture(t: TestContext, run?: (send: Send, response: ServerResponse) => void) {
	const server = createServer(async (req, res) => {
		let body = "";
		req.setEncoding("utf8");
		for await (const chunk of req) body += chunk;
		const { method, params, id } = JSON.parse(body);
		assert.equal(req.method, "POST");
		assert.equal(req.headers["mcp-method"], method);
		assert.equal(req.headers["mcp-protocol-version"], protocol);
		assert.equal(params._meta["io.modelcontextprotocol/protocolVersion"], protocol);
		const result = (value: unknown) => {
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify({ jsonrpc: "2.0", id, result: value }));
		};
		if (method === "events/stream") {
			assert.equal(req.headers["mcp-name"], "=?base64?Y2Fmw6k=?=");
			assert.equal(params.cursor, input.cursor);
			assert.deepEqual(params.arguments, input.arguments);
			assert.equal(params.name, input.name);
			assert.ok(params.heartbeatMs > 0);
			res.writeHead(200, { "content-type": "text/event-stream" });
			const send: Send = (method, params) => {
				const message = { jsonrpc: "2.0", method: `notifications/events/${method}`, params };
				res.write(`data: ${JSON.stringify(message)}\n\n`);
			};
			run?.(send, res);
			return;
		}
		assert.equal(req.headers["mcp-name"], undefined);
		if (method === "server/discover") return result({ supportedVersions: [protocol], capabilities: { events: {} } });
		assert.equal(method, "events/list");
		if (params.cursor === undefined) return result({ events: [], nextCursor: "next" });
		assert.equal(params.cursor, "next");
		result({ events: [{ name: input.name, delivery: ["push"], inputSchema: {}, payloadSchema: {} }] });
	});
	server.listen(0, "localhost");
	await once(server, "listening");
	const client = new McpClient({ name: "test", version: "1", protocol });
	t.after(async () => {
		await client.close();
		server.close();
		server.closeAllConnections();
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	await client.connect(
		new StreamableHttpTransport({ url: `http://localhost:${address.port}/events`, fetch: eventFetch }),
	);
	return client;
}

test("lists all pages without a routing name", async (t) => {
	const client = await fixture(t);
	assert.deepEqual(await discover(client, t.signal), [
		{ name: input.name, delivery: ["push"], inputSchema: {}, payloadSchema: {} },
	]);
});

test("resumes, serializes delivery, reports gaps, checkpoints heartbeats and closes on abort", async (t) => {
	const closed = Promise.withResolvers<void>();
	const client = await fixture(t, (send, res) => {
		res.on("close", () => closed.resolve());
		send("active", active);
		send("event", event);
		send("active", { ...active, truncated: true, cursor: "gap" });
		send("heartbeat", { cursor: "latest" });
	});
	const ac = new AbortController();
	const frames: Frame[] = [];
	await assert.rejects(
		stream(client, input, ac.signal, async (frame) => {
			if (frame.kind === "event") await setImmediate();
			frames.push(frame);
			if (frame.cursor === "latest") ac.abort();
		}),
		{ name: "AbortError" },
	);
	await closed.promise;
	assert.deepEqual(frames, [
		{ kind: "position", cursor: null, truncated: false },
		{ kind: "event", eventId: event.eventId, cursor: event.cursor, data: event.data, timestamp: event.timestamp },
		{ kind: "position", cursor: "gap", truncated: true },
		{ kind: "position", cursor: "latest", truncated: false },
	]);
});

test("receiver failure prevents later cursor advancement", async (t) => {
	const client = await fixture(t, (send) => {
		send("active", active);
		send("event", event);
		send("heartbeat", { cursor: "later" });
	});
	const received: Frame[] = [];
	await assert.rejects(
		stream(client, input, t.signal, async (frame) => {
			received.push(frame);
			if (frame.kind === "event") throw new Error("write failed");
		}),
		/write failed/,
	);
	assert.equal(received.length, 2);
});

test("termination rejects without leaking remote details", async (t) => {
	const client = await fixture(t, (send) => {
		send("active", active);
		send("terminated", { error: { message: "private" } });
	});
	await assert.rejects(
		stream(client, input, t.signal, async () => {}),
		{ message: "MCP event stream reported terminated" },
	);
});

test("a silent stream expires according to the agreed heartbeat", async (t) => {
	const client = await fixture(t, (send) => send("active", active));
	t.mock.timers.enable({ apis: ["setTimeout"] });
	await assert.rejects(
		stream(client, input, t.signal, async () => {
			t.mock.timers.tick(8000);
		}),
		/timed out/,
	);
});

test("a dropped response stream rejects after delivering queued frames", async (t) => {
	const client = await fixture(t, (send, res) => {
		send("active", active);
		send("event", event);
		res.end();
	});
	const received: Frame[] = [];
	await assert.rejects(
		stream(client, input, t.signal, async (frame) => {
			await setImmediate();
			received.push(frame);
		}),
	);
	assert.equal(received.at(-1)?.cursor, "new");
});
