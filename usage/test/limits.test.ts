// The parsers and the pacing, without a server.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { PlanLimits, SpendRow } from "../plugin/contract.ts";
import { limitName, tightest } from "../plugin/limit-names.ts";
import { claudeLimits, codexLimits, LIMIT_SOURCES, openCodeGoLimits } from "../plugin/limit-sources.ts";
import { type FoundPlan, LimitsReader, POLL_MS, REFRESH_GAP_MS } from "../plugin/limits-reader.ts";
import { totalsOf } from "../plugin/spend-totals.ts";
import { CLAUDE_TOKEN, CLAUDE_URL, claudeAnswer, codexAnswer, fakeProviders, goAnswer } from "./fakes.ts";

let fake: ReturnType<typeof fakeProviders> | undefined;
afterEach(() => fake?.restore());

const names = (windows: ReturnType<typeof claudeLimits>) => windows.map((one) => [limitName(one), one.usedPercent]);

it("reads each provider's limits with their names", () => {
	assert.deepEqual(names(claudeLimits(claudeAnswer())), [
		["5-hour", 41],
		["Weekly", 88.4],
		["Weekly Opus", 97],
	]);
	const now = Date.now();
	const codex = codexLimits(codexAnswer(), now);
	assert.deepEqual(names(codex), [
		["5-hour", 12],
		["Weekly", 50],
	]);
	assert.equal(codex[0]!.resetsAt, now + 3_600_000);
	assert.deepEqual(names(openCodeGoLimits(goAnswer())), [
		["5-hour", 3],
		["Weekly", 20],
		["Monthly", 35],
	]);
});

it("makes up nothing: what isn't a percent or a time is left out", () => {
	for (const body of [null, "x", 3, [], {}, { rate_limit: null }, { usage: [] }, { five_hour: null, limits: {} }]) {
		assert.deepEqual([claudeLimits(body), codexLimits(body, 0), openCodeGoLimits(body)], [[], [], []]);
	}
	const odd = claudeLimits({
		five_hour: { utilization: "40", resets_at: 5 },
		seven_day: { utilization: 130, resets_at: "soon" },
		limits: [{ kind: "weekly_scoped", percent: -1, scope: { model: { display_name: "Opus" } } }, null],
	});
	assert.deepEqual(odd, [{ id: "seven_day", hours: 168, usedPercent: 100 }]);
	// A window of unknown length isn't called 5-hour.
	assert.deepEqual(names(codexLimits({ rate_limit: { primary_window: { used_percent: 9 } } }, 0)), [
		["Main limit", 9],
	]);
});

it("ignores a limit past its reset when it looks for the fullest", () => {
	const windows = [
		{ id: "a", hours: 5, usedPercent: 99, resetsAt: 10 },
		{ id: "b", hours: 168, usedPercent: 20, resetsAt: 1000 },
	] as unknown as PlanLimits["windows"];
	assert.equal(tightest({ windows } as unknown as PlanLimits, 500)?.id, "b");
});

function reading(answer: unknown) {
	fake = fakeProviders({ [CLAUDE_URL]: answer });
	let now = 1_800_000_000_000;
	let shown: PlanLimits[] = [];
	const plan: FoundPlan = {
		provider: "p1" as ProviderId,
		name: "Mine",
		source: LIMIT_SOURCES[0]!,
		authorize: async () => ({ token: CLAUDE_TOKEN }),
	};
	const reader = new LimitsReader(
		(plans) => {
			shown = plans;
		},
		() => now,
	);
	return {
		reader,
		read: (force = false) => reader.read(async () => [plan], force),
		pass: (ms: number) => {
			now += ms;
		},
		plan: () => shown[0]!,
		asked: () => fake!.asked.length,
		answer: (next: unknown) => {
			fake!.answers[CLAUDE_URL] = next;
		},
	};
}

it("asks at most once per interval, and a refresh not twice at once", async () => {
	const r = reading(claudeAnswer());
	await Promise.all([r.read(), r.read(true), r.read()]);
	assert.equal(r.asked(), 1);
	await r.read(true);
	assert.equal(r.asked(), 1, "a refresh right after a reading asks nothing");
	r.pass(REFRESH_GAP_MS);
	await r.read(true);
	assert.equal(r.asked(), 2);
	r.pass(POLL_MS - 1);
	await r.read();
	assert.equal(r.asked(), 2);
	r.pass(1);
	await r.read();
	assert.equal(r.asked(), 3);
	assert.equal(fake!.asked[0]!.redirect, "error");
});

it("keeps the last reading after a 429, and waits as told whoever asks", async () => {
	const r = reading(claudeAnswer());
	await r.read();
	const readAt = r.plan().readAt;
	r.answer(new Response("slow down", { status: 429, headers: { "retry-after": "7200" } }));
	r.pass(POLL_MS);
	await r.read();
	assert.equal(r.plan().problem, "rateLimited");
	assert.equal(r.plan().readAt, readAt);
	assert.equal(r.plan().windows.length, 3);
	r.answer(claudeAnswer(1));
	r.pass(7_199_000);
	await r.read(true);
	assert.equal(r.asked(), 2, "not before the provider's own time");
	r.pass(1000);
	await r.read();
	assert.equal(r.asked(), 3);
	assert.equal(r.plan().problem, undefined);
	assert.equal(r.plan().windows[0]!.usedPercent, 1);
});

it("waits longer after each failure", async () => {
	const r = reading(new Response("no", { status: 500 }));
	await r.read();
	assert.deepEqual([r.plan().problem, r.plan().status, r.plan().windows], ["failed", 500, []]);
	r.pass(POLL_MS);
	await r.read();
	assert.equal(r.asked(), 1);
	r.pass(POLL_MS);
	await r.read();
	assert.equal(r.asked(), 2);
	r.pass(3 * POLL_MS);
	await r.read();
	assert.equal(r.asked(), 2);
});

it("says why without a word of the provider's or the token", async () => {
	for (const [answer, problem] of [
		[new Response("bad", { status: 401 }), "refused"],
		[new TypeError(`fetch failed for ${CLAUDE_TOKEN}`), "unreachable"],
		[new Response("<html>"), "unreadable"],
		[
			{ limits: [{ kind: "weekly_scoped", percent: 5, scope: { model: { display_name: CLAUDE_TOKEN } } }] },
			"unreadable",
		],
		[{ hello: 1 }, "noLimits"],
		[new Response("x".repeat(300_000)), "unreachable"],
	] as const) {
		const r = reading(answer);
		await r.read();
		assert.equal(r.plan().problem, problem);
		assert.ok(!JSON.stringify(r.plan()).includes("MARKER"));
		fake!.restore();
	}
});

it("sends nothing once reading was turned off, and shows nothing of a pass under way", async () => {
	const r = reading(claudeAnswer());
	const gate = Promise.withResolvers<{ token: string }>();
	const pass = r.reader.read(
		async () => [
			{ provider: "p1" as ProviderId, name: "Mine", source: LIMIT_SOURCES[0]!, authorize: () => gate.promise },
		],
		false,
	);
	await new Promise(setImmediate);
	r.reader.forget();
	gate.resolve({ token: CLAUDE_TOKEN });
	await pass;
	assert.equal(r.asked(), 0);
	assert.equal(r.plan(), undefined);
});

it("adds up use per model and per day in the reader's time zone", () => {
	const now = new Date(2026, 5, 15, 12).getTime();
	const row = (hoursAgo: number, model: string, cost: number): SpendRow => ({
		hour: Math.floor(now / 3_600_000) - hoursAgo,
		provider: "p",
		name: "Mine",
		model,
		input: 1,
		output: 2,
		cacheRead: 3,
		cacheWrite: 4,
		cost,
	});
	const rows = [row(200, "old", 9), row(30, "b", 2), row(1, "a", 1), row(0, "b", 3)];
	const day = totalsOf(rows, 1, now);
	assert.deepEqual([day.cost, day.tokens, day.models.map(({ model }) => model)], [4, 20, ["b", "a"]]);
	const week = totalsOf(rows, 7, now);
	assert.deepEqual(
		week.days.map(({ day, models }) => [new Date(day).getDate(), models.length]),
		[
			[15, 2],
			[14, 1],
		],
	);
	assert.equal(totalsOf(rows, 30, now).cost, 15);
});
