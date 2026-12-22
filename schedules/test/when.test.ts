import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { When } from "../plugin/contract.ts";
import { parseCron } from "../plugin/cron.ts";
import { newestMissed, nextRun, whenProblem } from "../plugin/when.ts";
import { formatWall, instantsOf, parseWall, wallAt } from "../plugin/zone.ts";

const PRAGUE = "Europe/Prague"; // Forward 2026-03-29 02:00 to 03:00, back 2026-10-25 03:00 to 02:00.
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const daily = (time: string, days = EVERY_DAY): When => ({ kind: "weekly", time, days });
const cron = (expression: string): When => ({ kind: "cron", expression });
const utc = (text: string) => Date.parse(`${text}Z`);

/** The next `count` runs after `from`, as UTC. */
function runs(when: When, from: string, count: number, zone = PRAGUE): string[] {
	const found: string[] = [];
	let at = utc(from);
	const anchor = at;
	for (let index = 0; index < count; index++) {
		const next = nextRun(when, zone, at, anchor);
		if (next === undefined) break;
		found.push(new Date(next).toISOString().slice(0, 16));
		at = next;
	}
	return found;
}

describe("daylight saving, clocks forward", () => {
	it("keeps the local time of a daily run", () => {
		assert.deepEqual(runs(daily("09:00"), "2026-03-27T12:00", 3), [
			"2026-03-28T08:00",
			"2026-03-29T07:00",
			"2026-03-30T07:00",
		]);
	});
	it("runs a skipped time once, later by the jump", () => {
		assert.deepEqual(runs(daily("02:30"), "2026-03-28T00:00", 3), [
			"2026-03-28T01:30",
			"2026-03-29T01:30", // 03:30 on the clock.
			"2026-03-30T00:30",
		]);
	});
	it("runs an hourly cron every real hour", () => {
		assert.deepEqual(runs(cron("0 * * * *"), "2026-03-28T23:30", 3), [
			"2026-03-29T00:00",
			"2026-03-29T01:00",
			"2026-03-29T02:00",
		]);
	});
});

describe("daylight saving, clocks back", () => {
	it("runs a repeated time once, the first time", () => {
		assert.deepEqual(runs(daily("02:30"), "2026-10-24T12:00", 2), ["2026-10-25T00:30", "2026-10-26T01:30"]);
		assert.deepEqual(runs(cron("30 2 * * *"), "2026-10-24T12:00", 2), ["2026-10-25T00:30", "2026-10-26T01:30"]);
	});
	it("runs an hourly cron every real hour", () => {
		assert.deepEqual(runs(cron("0 * * * *"), "2026-10-24T23:30", 4), [
			"2026-10-25T00:00",
			"2026-10-25T01:00",
			"2026-10-25T02:00",
			"2026-10-25T03:00",
		]);
	});
	it("counts real time for every N minutes", () => {
		assert.deepEqual(runs({ kind: "every", minutes: 60 }, "2026-10-24T23:30", 3), [
			"2026-10-25T00:30",
			"2026-10-25T01:30",
			"2026-10-25T02:30",
		]);
	});
	it("knows both instants of a repeated time and none of a skipped one", () => {
		assert.equal(instantsOf(parseWall("2026-10-25T02:30")!, PRAGUE).length, 2);
		assert.equal(instantsOf(parseWall("2026-03-29T02:30")!, PRAGUE).length, 0);
	});
	it("does the same where the clock changes by half an hour", () => {
		const zone = "Australia/Lord_Howe"; // Back 2026-04-05 02:00 to 01:30, forward 2026-10-04 02:00 to 02:30.
		assert.equal(runs(daily("01:45"), "2026-04-04T00:00", 2, zone).length, 2);
		const [skipped] = runs(daily("02:10"), "2026-10-03T12:00", 1, zone);
		assert.equal(formatWall(wallAt(utc(skipped!), zone)), "2026-10-04T02:40");
	});
});

describe("days and cron", () => {
	it("runs on chosen days only", () => {
		// 2026-03-06 is a Friday.
		assert.deepEqual(runs(daily("09:00", [1, 5]), "2026-03-06T00:00", 3), [
			"2026-03-06T08:00",
			"2026-03-09T08:00",
			"2026-03-13T08:00",
		]);
	});
	it("reads names, ranges, steps and 7 as Sunday", () => {
		assert.deepEqual(parseCron("*/20 9-17/4 1,15 jan-mar *")?.minutes, [0, 20, 40]);
		assert.deepEqual(parseCron("0 9-17/4 * * *")?.hours, [9, 13, 17]);
		assert.equal(parseCron("0 0 * * 7")?.matchesDay(1, 1, 0), true);
		assert.equal(parseCron("0 0 * * mon-fri")?.matchesDay(1, 1, 6), false);
		// Both days restricted: either is enough.
		assert.equal(parseCron("0 0 13 * fri")?.matchesDay(13, 1, 2), true);
	});
	it("refuses what is no cron line", () => {
		for (const bad of [
			"",
			"* * * *",
			"60 * * * *",
			"0 24 * * *",
			"5-1 * * * *",
			"*/0 * * * *",
			"a * * * *",
			"@daily",
		])
			assert.equal(parseCron(bad), undefined, bad);
	});
	it("finds a leap day and gives up on a day that never comes", () => {
		assert.deepEqual(runs(cron("0 12 29 2 *"), "2026-03-01T00:00", 1, "UTC"), ["2028-02-29T12:00"]);
		assert.equal(whenProblem(cron("0 0 31 2 *"), "UTC", 0, 5), "never");
	});
});

describe("limits", () => {
	it("refuses runs too close together, over midnight too", () => {
		assert.equal(whenProblem(cron("* * * * *"), PRAGUE, 0, 5), "often");
		assert.equal(whenProblem(cron("0,3 9 * * *"), PRAGUE, 0, 5), "often");
		assert.equal(whenProblem(cron("0,58 0,23 * * *"), PRAGUE, 0, 5), "often");
		assert.equal(whenProblem(cron("*/5 * * * *"), PRAGUE, 0, 5), undefined);
		assert.equal(whenProblem({ kind: "every", minutes: 4 }, PRAGUE, 0, 5), "often");
	});
	it("refuses a past time, an unknown zone and no such time", () => {
		assert.equal(whenProblem({ kind: "once", at: 5 as EpochMs }, PRAGUE, 10, 5), "past");
		assert.equal(whenProblem(daily("09:00"), "Mars/Olympus", 0, 5), "zone");
		assert.equal(whenProblem(daily("9:00"), PRAGUE, 0, 5), "time");
	});
});

describe("missed runs", () => {
	const HOUR = 3_600_000;
	it("gives only the newest within the window", () => {
		const due = utc("2026-03-06T08:00");
		const every: When = { kind: "every", minutes: 30 };
		assert.equal(newestMissed(every, PRAGUE, due, due + HOUR, due + 5 * HOUR + 1), due + 5 * HOUR);
		assert.equal(newestMissed(daily("09:00"), PRAGUE, due, due - HOUR, due + HOUR), due);
		assert.equal(newestMissed(daily("09:00"), PRAGUE, due, due + HOUR, due + 7 * HOUR), undefined);
	});
});
