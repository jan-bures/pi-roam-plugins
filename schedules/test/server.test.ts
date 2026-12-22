import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type PiRoamPrincipal,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { AgentSchedules, type Draft, type Schedule } from "../plugin/contract.ts";
import * as w from "./world.ts";

const { context, HOUR, DAY, MINUTE } = w;
let t: TestServer;
let owner: PagePerson;
let folder: string;
let place: WorkspaceId;

beforeEach(async () => {
	w.setClock("2026-03-06T06:00:00Z"); // A Friday, 07:00 in Prague.
	folder = await w.folder();
	t = await testServer({ plugins: w.PLUGINS }, context);
	owner = await machineOwner(t, context);
	({ place } = await w.project(t, owner, folder, ["All green."]));
});
afterEach(async () => {
	if (t !== undefined && t.errors.length > 0) console.dir(t.errors, { depth: 8 });
	await t?.close(context);
	await w.removed(folder);
});

const draft = (change: Partial<Draft> = {}): Draft => ({
	name: "Check CI",
	prompt: "Say whether CI is green.",
	when: { kind: "weekly", time: "09:00", days: [1, 2, 3, 4, 5] },
	zone: "Europe/Prague",
	target: { kind: "new", workspace: place },
	...change,
});
const only = async (who: PiRoamPrincipal = owner) => (await w.list(t, who))[0]!;
/** Waits for the newest run to be in `state`. */
const run = (state: string, who: PiRoamPrincipal = owner) =>
	w.eventually(`a run ${state}`, async () => (await only(who)).runs.find((one) => one.state === state));
const ended = async () => {
	await run("running");
	w.setClock(w.now() + MINUTE);
	return run("done");
};
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));

describe("a person's schedule", () => {
	it("starts a session at its time, once, and says how it went", async () => {
		await w.save(t, owner, draft());
		assert.equal((await only()).next, Date.parse("2026-03-06T08:00:00Z"));
		await quiet();
		assert.deepEqual((await only()).runs, []);
		w.setClock("2026-03-06T08:00:01Z");
		const { session, trigger } = await ended();
		assert.equal(trigger, "time");
		const { answers } = await w.answers(t, session!);
		assert.deepEqual(
			answers.map(({ text, author }) => [text, author?.kind, author?.name]),
			[["All green.", "plugin", "Check CI"]],
		);
		await quiet();
		const after = await only();
		assert.equal(after.runs.length, 1);
		assert.equal(after.next, Date.parse("2026-03-09T08:00:00Z"), "Monday");
	});

	it("does not run an occurrence again when the clock goes back", async () => {
		await w.save(t, owner, draft());
		w.setClock("2026-03-06T08:00:01Z");
		await ended();
		w.setClock("2026-03-06T07:59:00Z");
		await w.book(t, owner, async (book, ctx) => {
			const { id } = await only();
			await book.enable({ id, on: false }, ctx);
			await book.enable({ id, on: true }, ctx);
		});
		w.setClock("2026-03-06T08:00:01Z");
		await w.eventually("the next day", async () => (await only()).next === Date.parse("2026-03-09T08:00:00Z"));
		await quiet();
		assert.equal((await only()).runs.length, 1);
	});

	it("goes to one session when asked, and skips while its last run is under way", async () => {
		const session = await w.session(t, owner, place, "Errands");
		await w.save(t, owner, draft({ when: { kind: "every", minutes: 5 }, target: { kind: "session", session } }));
		w.setClock(w.now() + 5 * MINUTE);
		await run("running");
		// Within the settling time a run counts as going on: hold it there while the next falls due.
		const { id } = await only();
		await assert.rejects(w.book(t, owner, (book, ctx) => book.run({ id }, ctx)));
		w.setClock(w.now() + MINUTE);
		await run("done");
		w.setClock(w.now() + 4 * MINUTE);
		await w.eventually("a second answer", async () => (await w.answers(t, session)).answers.length === 2);
		assert.equal((await only()).targetName, "Errands");
	});

	it("runs now by hand, pauses, and is deleted", async () => {
		const { id } = await w.save(t, owner, draft());
		await w.book(t, owner, (book, ctx) => book.run({ id }, ctx));
		await ended();
		await w.book(t, owner, (book, ctx) => book.enable({ id, on: false }, ctx));
		w.setClock("2026-03-06T09:00:00Z");
		await quiet();
		const paused = await only();
		assert.deepEqual([paused.enabled, paused.next, paused.runs.length], [false, undefined, 1]);
		await w.book(t, owner, (book, ctx) => book.remove({ id }, ctx));
		assert.deepEqual(await w.list(t, owner), []);
	});

	it("is refused when too often, in the past, or somewhere they may not make sessions", async () => {
		await assert.rejects(w.save(t, owner, draft({ when: { kind: "every", minutes: 1 } })));
		await assert.rejects(w.save(t, owner, draft({ when: { kind: "once", at: (w.now() - 1) as never } })));
		const eve = await person(t, { name: "Eve" }, context);
		await assert.rejects(w.save(t, eve, draft()));
		const session = await w.session(t, owner, place, "Private matters");
		await assert.rejects(w.save(t, eve, draft({ target: { kind: "session", session } })));
	});
});

describe("other people", () => {
	it("see and touch nothing of it", async () => {
		const { id } = await w.save(t, owner, draft());
		const ann = await person(t, { name: "Ann", in: [place] }, context);
		assert.deepEqual(await w.list(t, ann), []);
		await assert.rejects(w.save(t, ann, draft({ prompt: "Mine now." }), id));
		await assert.rejects(w.book(t, ann, (book, ctx) => book.run({ id }, ctx)));
		await assert.rejects(w.book(t, ann, (book, ctx) => book.remove({ id }, ctx)));
	});

	it("can be stopped by the Pi's owner, never made to say something else", async () => {
		const ann = await person(t, { name: "Ann", in: [place] }, context);
		const { id } = await w.save(t, ann, draft());
		const seen = await only();
		assert.deepEqual(
			[seen.edits, seen.prompt, seen.madeBy],
			[false, undefined, { kind: "person", name: "Ann", you: false }],
		);
		await assert.rejects(w.save(t, owner, draft({ prompt: "Other words." }), id));
		await w.book(t, owner, (book, ctx) => book.enable({ id, on: false }, ctx));
		assert.equal((await only(ann)).enabled, false);
	});

	it("lose their runs with their role", async () => {
		const ann = await person(t, { name: "Ann", in: [place] }, context);
		await w.save(t, ann, draft());
		await w.as(t, owner, async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: place }), "share")!;
			await share.setRole({ party: { kind: "person", person: ann.person }, role: "viewer" }, ctx);
		});
		w.setClock("2026-03-06T08:00:01Z");
		const refused = await run("refused", ann);
		assert.deepEqual([refused.note, refused.session], ["place", undefined]);
		const after = await only(ann);
		assert.deepEqual([after.enabled, after.stopped], [false, true]);
	});
});

describe("a restart", () => {
	it("makes up for one missed run, not for each", async () => {
		await w.save(t, owner, draft({ when: { kind: "every", minutes: 30 } }));
		await t.stop(context);
		w.setClock(w.now() + 5 * HOUR + 10 * MINUTE);
		t = await testServer({ plugins: w.PLUGINS, dataDir: t.dataDir }, context);
		await run("running");
		await quiet();
		const { runs, next } = await only();
		assert.equal(runs.length, 1);
		assert.equal(runs[0]!.trigger, "late");
		assert.equal(runs[0]!.at, Date.parse("2026-03-06T11:00:00Z"));
		assert.equal(next, Date.parse("2026-03-06T11:30:00Z"));
	});

	it("lets an old one go, and says so", async () => {
		await w.save(t, owner, draft());
		await t.stop(context);
		w.setClock(w.now() + 2 * HOUR + 7 * HOUR);
		t = await testServer({ plugins: w.PLUGINS, dataDir: t.dataDir }, context);
		await run("missed");
		await quiet();
		assert.equal((await only()).runs.length, 1);
	});

	it("does not run a finished one again", async () => {
		await w.save(t, owner, draft({ when: { kind: "once", at: (w.now() + HOUR) as never } }));
		w.setClock(w.now() + HOUR);
		const { session } = await ended();
		await t.stop(context);
		t = await testServer({ plugins: w.PLUGINS, dataDir: t.dataDir }, context);
		await quiet();
		const after = await only();
		assert.deepEqual([after.enabled, after.runs.length], [false, 1]);
		assert.equal((await w.answers(t, session!)).answers.length, 1);
	});
});

describe("an agent's schedule", () => {
	const agents = <T>(session: SessionId, fn: (book: Book, ctx: w.Root) => Promise<T>) =>
		w.as(t, { kind: "worker", session }, async (ctx) => fn(await ctx.get(AgentSchedules, {}), ctx));
	type Book = Awaited<ReturnType<typeof agentBook>>;
	const agentBook = (ctx: w.Root) => ctx.get(AgentSchedules, {});
	const every: Draft["when"] = { kind: "every", minutes: 15 };

	it("is shown as made by that session's agent, and runs in it", async () => {
		const session = await w.session(t, owner, place, "Errands");
		const target = { kind: "session", session } as const;
		await agents(session, (book, ctx) => book.save({ draft: draft({ when: every, target }) }, ctx));
		assert.deepEqual((await only()).madeBy, { kind: "agent", session, name: "Errands" });
		w.setClock(w.now() + 15 * MINUTE);
		assert.equal((await ended()).session, session);
	});

	it("reaches no other session, sets no webhook, and keeps its distance", async () => {
		const session = await w.session(t, owner, place, "Errands");
		const other = await w.session(t, owner, place, "Other");
		const mine = await w.save(t, owner, draft());
		await agents(session, async (book, ctx) => {
			const tried = (change: Partial<Draft>) => book.save({ draft: draft(change) }, ctx);
			await assert.rejects(tried({ target: { kind: "session", session: other } }));
			await assert.rejects(tried({ when: { kind: "every", minutes: 5 } }));
			await assert.rejects(tried({ when: { kind: "webhook", signed: false } }));
			assert.deepEqual(await book.list({}, ctx), []);
			await assert.rejects(book.save({ id: mine.id, draft: draft() }, ctx));
			await assert.rejects(book.remove({ id: mine.id }, ctx));
		});
	});

	it("is bounded in number", async () => {
		const session = await w.session(t, owner, place, "Errands");
		await agents(session, async (book, ctx) => {
			for (let index = 0; index < 10; index++)
				await book.save({ draft: draft({ when: every, target: { kind: "session", session } }) }, ctx);
			await assert.rejects(
				book.save({ draft: draft({ when: every, target: { kind: "session", session } }) }, ctx),
				/too many/,
			);
		});
	});

	it("stops when its session is archived", async () => {
		const session = await w.session(t, owner, place, "Errands");
		const target = { kind: "session", session } as const;
		await agents(session, (book, ctx) => book.save({ draft: draft({ when: every, target }) }, ctx));
		await w.as(t, owner, async (ctx) =>
			withTicks(await ctx.get(Workspace, { workspace: place }), "move")!.archiveWorkspace(
				{ workspace: session as unknown as WorkspaceId, archived: true },
				ctx,
			),
		);
		w.setClock(w.now() + 15 * MINUTE);
		assert.equal((await run("refused")).note, "own");
	});
});

describe("a webhook", () => {
	const post = (path: string, body: string, headers: Record<string, string> = {}) =>
		fetch(`http://127.0.0.1:${t.port}${path}`, { method: "POST", body, headers });
	const sign = (secret: string, body: string) => ({
		"x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
	});
	const make = async (signed: boolean) => (await w.save(t, owner, draft({ when: { kind: "webhook", signed } }))).hook!;

	it("starts a run with the body fenced as data", async () => {
		const { path } = await make(false);
		assert.equal((await post(path, '{"status":"failed"}')).status, 202);
		const { session } = await ended();
		assert.equal((await w.answers(t, session!)).answers.length, 1);
		assert.ok(await w.stored(t, /<webhook-data-[0-9a-f]{24}>/), "the agent got it between marks");
		const { runs, name } = await only();
		assert.deepEqual([runs[0]!.trigger, name], ["webhook", "Check CI"]);
	});

	it("wants the right signature, and takes a signed request once", async () => {
		const { path, secret } = await make(true);
		const body = '{"action":"completed"}';
		assert.equal((await post(path, body)).status, 401);
		assert.equal((await post(path, body, sign("wrong", body))).status, 401);
		assert.equal((await post(path, `${body} `, sign(secret!, body))).status, 401);
		const good = { ...sign(secret!, body), "x-github-delivery": "one" };
		assert.equal((await post(path, body, good)).status, 202);
		assert.equal((await post(path, body, good)).status, 200);
		assert.equal((await post(path, body, { ...good, "x-github-delivery": "two" })).status, 200, "a replay");
		await quiet();
		assert.equal((await only()).runs.length, 1);
	});

	it("ignores a repeated delivery id without a signature too", async () => {
		const { path } = await make(false);
		assert.equal((await post(path, "a", { "x-github-delivery": "one" })).status, 202);
		assert.equal((await post(path, "b", { "x-github-delivery": "one" })).status, 200);
	});

	it("is found only at its address, and not at the old one after a change", async () => {
		const { path } = await make(false);
		assert.equal((await post(`${path}x`, "{}")).status, 404);
		assert.equal((await post(path.replace(/hook\/[^/]+/, "hook/AAAAAAAAAAAAAAAA"), "{}")).status, 404);
		const { id } = await only();
		const next = await w.book(t, owner, (book, ctx) => book.rotate({ id }, ctx));
		assert.equal((await post(path, "{}")).status, 404);
		assert.equal((await post(next.path, "{}")).status, 202);
	});

	it("is limited in size and number, and off while paused", async () => {
		const { path } = await make(false);
		assert.equal((await post(path, "x".repeat(300_000))).status, 413);
		for (let index = 0; index < 10; index++) assert.equal((await post(path, `${index}`)).status, 202);
		const limited = await post(path, "11");
		assert.deepEqual([limited.status, limited.headers.get("retry-after")], [429, "60"]);
		const { id } = await only();
		await w.book(t, owner, (book, ctx) => book.enable({ id, on: false }, ctx));
		w.setClock(w.now() + DAY);
		assert.equal((await post(path, "12")).status, 409);
	});

	it("keeps neither its address nor its secret in what the page reads", async () => {
		const { path, secret } = await make(true);
		const read = JSON.stringify((await w.list(t, owner)) satisfies Schedule[]);
		assert.ok(!read.includes(secret!));
		assert.ok(!read.includes(path.split("/").at(-1)!));
	});
});
