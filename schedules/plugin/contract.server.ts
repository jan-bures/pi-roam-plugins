// The server facet's own names: the store and the clock.

import {
	arr,
	bool,
	EpochMs,
	epochNow,
	int,
	method,
	nul,
	obj,
	oneOf,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Draft, RunNote, RunState, ScheduleId } from "./contract.ts";
import { schedulesPlugin } from "./plugin.ts";

/** No next run. A number, so that the index of due schedules holds every row. */
export const NEVER = 8_640_000_000_000_000 as EpochMs;

/** Whom a schedule acts for: a person's id, or the session whose agent made it. */
export const Maker = obj({ kind: oneOf("person", "agent"), id: str() });
export type Maker = Static<typeof Maker>;

export const ScheduleRow = obj({
	id: ScheduleId,
	maker: Maker,
	draft: Draft,
	enabled: bool(),
	stopped: bool(),
	nextAt: EpochMs,
	createdAt: EpochMs,
	/** SHA-256 of the webhook address's secret half; empty without a webhook. */
	hookHash: str(),
	/** Pi's vault token of the signing secret; empty when unsigned. */
	secretToken: str(),
});
export type ScheduleRow = Static<typeof ScheduleRow>;

export const RunRow = obj({
	id: str(),
	schedule: ScheduleId,
	at: EpochMs,
	trigger: oneOf("time", "late", "hand", "webhook"),
	state: RunState,
	note: RunNote,
	detail: str(),
	session: str(),
	tries: int(),
	sentAt: EpochMs,
	/** What the webhook sent, until it is delivered. */
	payload: str(),
});
export type RunRow = Static<typeof RunRow>;

const ById = obj({ id: str() });

/** The schedules, their runs and the webhook deliveries seen. It checks no caller: `book.ts` does. */
export const ScheduleStore = schedulesPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		revision: int(),
		all: method(obj({}), arr(ScheduleRow)),
		get: method(ById, union([ScheduleRow, nul()])),
		/** Adds a schedule, unless its maker or the agents together have too many. */
		add: method(obj({ row: ScheduleRow }), bool()),
		/** Replaces what a person or agent sets; false when it is gone. */
		replace: method(obj({ row: ScheduleRow }), bool()),
		enable: method(obj({ id: str(), on: bool(), now: EpochMs, stopped: bool() })),
		setHook: method(obj({ id: str(), hookHash: str(), secretToken: str() })),
		remove: method(ById),
		/** Drops the old runs of schedules that are gone. */
		sweep: method(obj({ now: EpochMs })),
		/** Turns what is due at `now` into runs and moves each schedule on, in one commit. */
		claim: method(obj({ now: EpochMs })),
		/** A run asked for by hand; false while one is under way. */
		startByHand: method(obj({ id: str(), run: str(), now: EpochMs }), oneOf("started", "busy", "budget", "gone")),
		/** A webhook's delivery. `keys`: what makes it the same delivery as an earlier one. */
		deliver: method(
			obj({ id: str(), run: str(), keys: arr(str()), payload: str(), now: EpochMs }),
			oneOf("accepted", "duplicate", "limited", "paused", "gone"),
		),
		runs: method(ById, arr(RunRow)),
		/** The runs not settled, oldest first. */
		open: method(obj({}), arr(RunRow)),
		putRun: method(obj({ row: RunRow })),
	},
});

/** What the server reads the time from. A test contributes its own. */
export type Clock = {
	now(): EpochMs;
	readonly tickMs: number;
	/** How long after a start the engine waits: the plugins that say who may do what load meanwhile. */
	readonly startMs: number;
};

const SYSTEM: Clock = { now: epochNow, tickMs: 5_000, startMs: 10_000 };

export const Clocks = schedulesPlugin.registry<Clock, Clock>("clock", { version: 1 });

/** The first clock contributed, else the system's. */
export const composeClock = (table: readonly { readonly value: Clock }[]): Clock => table[0]?.value ?? SYSTEM;
