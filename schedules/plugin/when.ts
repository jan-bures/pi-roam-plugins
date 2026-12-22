// When a schedule runs next: pure functions of the schedule and a time, shared by the server, the page and the tools.
//
// Daylight saving: "every N minutes" counts real time. A time of day runs once a day: the first of two when the clock
// is set back, moved on by the jump when the clock skips it. A cron line with `*` hours runs every real hour.

import type { When } from "./contract.ts";
import { parseCron } from "./cron.ts";
import { asUtc, instantOf, instantsOf, isZone, type Wall, wallAt, wallOfUtc } from "./zone.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The closest two runs of one schedule may be. Each run is an agent at work, and one at a time is plenty. */
export const MIN_MINUTES = 5;

/** What agents may set: they can't tell a runaway from the inside, so theirs are kept further apart. */
export const MIN_MINUTES_AGENT = 15;

/** Far enough for a 29 February on a chosen weekday. */
const HORIZON_DAYS = 366 * 28;

type Calendar = {
	/** Minutes of the day, ascending. */
	readonly times: readonly number[];
	readonly everyHour: boolean;
	matchesDay(day: number, month: number, weekday: number): boolean;
};

/** `HH:MM` as minutes of the day. */
export function minutesOf(time: string): number | undefined {
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
	return match === null ? undefined : Number(match[1]) * 60 + Number(match[2]);
}

function calendarOf(when: When): Calendar | undefined {
	if (when.kind === "weekly") {
		const time = minutesOf(when.time);
		if (time === undefined || when.days.length === 0) return undefined;
		return { times: [time], everyHour: false, matchesDay: (_day, _month, weekday) => when.days.includes(weekday) };
	}
	if (when.kind !== "cron") return undefined;
	const cron = parseCron(when.expression);
	if (cron === undefined) return undefined;
	return {
		times: cron.hours.flatMap((hour) => cron.minutes.map((minute) => hour * 60 + minute)),
		everyHour: cron.everyHour,
		matchesDay: cron.matchesDay,
	};
}

/**
 * The first run after `after`; undefined when there is none. `anchor` is where "every N minutes" counts from: its last
 * due time, or when it was set.
 */
export function nextRun(when: When, zone: string, after: number, anchor: number): number | undefined {
	switch (when.kind) {
		case "webhook":
			return undefined;
		case "once":
			return when.at > after ? when.at : undefined;
		case "every": {
			const step = when.minutes * MINUTE;
			return anchor > after ? anchor : anchor + (Math.floor((after - anchor) / step) + 1) * step;
		}
		default: {
			const calendar = calendarOf(when);
			return calendar === undefined ? undefined : nextOnCalendar(calendar, zone, after);
		}
	}
}

function nextOnCalendar({ times, everyHour, matchesDay }: Calendar, zone: string, after: number): number | undefined {
	const today = wallAt(after, zone);
	const midnight = asUtc({ ...today, hour: 0, minute: 0 });
	// From the day before: a time the clock skipped late in the evening lands on the next day.
	for (let offset = -1; offset <= HORIZON_DAYS; offset++) {
		const date = wallOfUtc(midnight + offset * DAY);
		if (!matchesDay(date.day, date.month, new Date(midnight + offset * DAY).getUTCDay())) continue;
		let best: number | undefined;
		for (const time of times) {
			const wall: Wall = { ...date, hour: Math.floor(time / 60), minute: time % 60 };
			for (const at of everyHour ? instantsOf(wall, zone) : [instantOf(wall, zone)])
				if (at > after && (best === undefined || at < best)) best = at;
		}
		if (best !== undefined) return best;
	}
	return undefined;
}

/**
 * The newest run time in (`since`, `now`], given `due`, the oldest one not run yet: what a server that was down makes
 * up for, once. Undefined when every missed one is older than `since`.
 */
export function newestMissed(when: When, zone: string, due: number, since: number, now: number): number | undefined {
	let found = due > since && due <= now ? due : undefined;
	let at = nextRun(when, zone, Math.max(due, since), due);
	while (at !== undefined && at <= now) {
		found = at;
		at = nextRun(when, zone, at, due);
	}
	return found;
}

export type WhenProblem = "zone" | "past" | "often" | "time" | "days" | "cron" | "never";

/** Why `when` can't be a schedule set at `now`; undefined when it can. */
export function whenProblem(when: When, zone: string, now: number, minMinutes: number): WhenProblem | undefined {
	if (!isZone(zone)) return "zone";
	switch (when.kind) {
		case "webhook":
			return undefined;
		case "once":
			return when.at > now ? undefined : "past";
		case "every":
			return when.minutes >= minMinutes ? undefined : "often";
		case "weekly":
			if (minutesOf(when.time) === undefined) return "time";
			return when.days.length > 0 ? undefined : "days";
		case "cron": {
			const calendar = calendarOf(when);
			if (calendar === undefined) return "cron";
			if (closest(calendar.times) < minMinutes) return "often";
			return nextRun(when, zone, now, now) === undefined ? "never" : undefined;
		}
	}
}

/** The fewest minutes between two of `times`, over midnight too. */
function closest(times: readonly number[]): number {
	let least = 24 * 60 - times.at(-1)! + times[0]!;
	for (let index = 1; index < times.length; index++) least = Math.min(least, times[index]! - times[index - 1]!);
	return least;
}
