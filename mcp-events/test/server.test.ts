import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, TEST_MODEL_PROVIDER, testModelProvider, testServer } from "@earendil-works/pi-roam/v1/testing";
import { AgentEvents, EventBook } from "../plugin/contract.ts";
import { reserve } from "../plugin/delivery.ts";
import { EventSourceKind } from "../plugin/source.ts";

async function wait(read: () => Promise<boolean>) {
	for (let i = 0; i < 200; i++) {
		if (await read()) return;
		await delay(60);
	}
	assert.fail("Timed out waiting for delivery");
}

test("budget survives a repeated delivery, expires, and is shared by all subscriptions in the session", () => {
	const first = reserve([], "s", "a", 0)!;
	const full = ["b", "c", "d"].reduce((rows, key) => reserve(rows, "s", key, 1)!, first);
	assert.equal(reserve(full, "s", "e", 2), null);
	assert.deepEqual(reserve(full, "s", "a", 2), full);
	assert.ok(reserve(full, "elsewhere", "e", 2));
	assert.ok(reserve(full, "s", "e", 60002));
});

test("filtered push wakes one session, survives disconnect, ignores replay and stops", async (t) => {
	const streams: ServerResponse[] = [];
	const cursors: string[] = [];
	const send = (stream: ServerResponse, method: string, params: unknown) =>
		stream.write(`data: ${JSON.stringify({ jsonrpc: "2.0", method: `notifications/events/${method}`, params })}\n\n`);
	const emit = (index: number, id: string) =>
		send(streams[index]!, "event", {
			name: "job.done",
			data: { result: "ok" },
			eventId: id,
			timestamp: new Date().toISOString(),
			cursor: id,
		});
	const http = createServer(async (req, res) => {
		let body = "";
		for await (const chunk of req) body += chunk;
		const { method, id, params } = JSON.parse(body);
		if (method === "events/stream") {
			assert.deepEqual(params.arguments, { job: "one" });
			assert.equal(req.headers["mcp-name"], "job.done");
			streams.push(res);
			cursors.push(params.cursor);
			res.writeHead(200, { "content-type": "text/event-stream" });
			send(res, "active", {
				cursor: params.cursor ?? "initial",
				truncated: streams.length === 2,
				heartbeatMs: 15000,
			});
			return;
		}
		const result =
			method === "server/discover"
				? {
						supportedVersions: ["2026-07-28"],
						capabilities: { extensions: { "io.modelcontextprotocol/events": {} } },
					}
				: { events: [{ name: "job.done", delivery: ["push"], inputSchema: {}, payloadSchema: {} }] };
		res.writeHead(200, { "content-type": "application/json" });
		res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
	});
	http.listen(0, "localhost");
	await once(http, "listening");
	const addr = http.address();
	assert.ok(addr && typeof addr !== "string");
	const folder = await mkdtemp(join(tmpdir(), "events-"));
	t.after(async () => {
		http.close();
		http.closeAllConnections();
		await rm(folder, { recursive: true, force: true });
	});
	let pi = await testServer(
		{ plugins: [fileURLToPath(new URL("../plugin/", import.meta.url)), TEST_MODEL_PROVIDER] },
		context,
	);
	t.after(async () => {
		await pi.close(context);
		assert.deepEqual(pi.errors, []);
	});
	const person = await owner(pi, context);
	const by = { kind: "person", person: person.person } as const;
	const { server, session, other } = await pi.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const workspace = await things.pi({}, ctx);
		const provider = await testModelProvider(
			pi,
			{ workspace, by: person, script: ["Handled.", "Again.", "Last."] },
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const { workspace: place } = await makeWorkspace(
			things,
			Project,
			{ workspace, name: "Shop", input: { folder: ids.folder(folder), model }, by },
			ctx,
		);
		const make = async (name: string) =>
			(await makeWorkspace(things, SessionWorkspace, { workspace: place, name, input: {}, by }, ctx))
				.workspace as SessionId;
		const session = await make("Wake");
		const other = await make("Quiet");
		const { thing: server } = await makeThing(
			things,
			EventSourceKind,
			{ workspace, name: "Jobs", input: { url: `http://localhost:${addr.port}/mcp` }, by },
			ctx,
		);
		return { server, session, other };
	}, context);
	let worker = await pi.client({ kind: "worker", session }, context);
	const otherWorker = await pi.client({ kind: "worker", session: other }, context);
	let page = await pi.client(person, context);
	const list = () => page.root(async (ctx) => (await ctx.get(EventBook, {})).list({}, ctx), context);
	await assert.rejects(worker.root(async (ctx) => ctx.get(EventBook, {}), context));
	const draft = { server, name: "job.done", prompt: "Summarize this job.", arguments: { job: "one" } };
	const sub = await worker.root(async (ctx) => {
		const agent = await ctx.get(AgentEvents, {});
		assert.deepEqual(await agent.sources({}, ctx), [{ server, label: "Jobs" }]);
		await assert.rejects(agent.subscribe({ ...draft, name: "not.listed" }, ctx));
		return agent.subscribe({ ...draft, once: false }, ctx);
	}, context);
	await wait(async () => (await list())[0]?.status === "listening");
	await otherWorker.root(async (ctx) => {
		const agent = await ctx.get(AgentEvents, {});
		assert.deepEqual(await agent.list({}, ctx), []);
		await agent.remove({ id: sub.id }, ctx);
	}, context);
	// No page or worker is needed for the persisted stream to re-open.
	pi = await pi.restart(context);
	await wait(async () => streams.length === 2);
	assert.equal(cursors[1], "initial");
	streams.shift();
	cursors.shift();
	worker = await pi.client({ kind: "worker", session }, context);
	page = await pi.client(person, context);
	emit(0, "first");
	await wait(async () => (await list())[0]?.delivered === 1);
	streams[0]!.end();
	await wait(async () => streams.length === 2);
	assert.equal(cursors[1], "first");
	emit(1, "first");
	emit(1, "second");
	await wait(async () => (await list())[0]?.delivered === 2);
	assert.equal((await list())[0]?.gap, true);
	await page.root(async (ctx) => (await ctx.get(EventBook, {})).remove({ id: sub.id }, ctx), context);
	await wait(async () => streams[1]!.closed);
	assert.deepEqual(await list(), []);
	await worker.root(async (ctx) => (await ctx.get(AgentEvents, {})).subscribe(draft, ctx), context);
	await wait(async () => streams.length === 3);
	emit(2, "third");
	emit(2, "fourth");
	await wait(async () => (await list())[0]?.status === "done");
	assert.equal((await list())[0]?.delivered, 1);
	await wait(async () =>
		pi.host.root(async (ctx) => {
			const { answers } = await (await ctx.get(SessionControl, { session })).answer({ entries: 50 }, ctx);
			return answers.some((a) => a.author?.kind === "plugin" && a.author.name === "MCP events");
		}, context),
	);
});
