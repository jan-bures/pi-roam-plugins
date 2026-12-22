// The plugin's declarations, imported by every facet. The page holds `ScheduleBook` as a person, a session's worker
// `AgentSchedules` as its agents. Both decide on the server what the caller may do; neither takes who calls as input.

import {
	arr,
	bool,
	EpochMs,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	type ThingId,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { schedulesPlugin } from "./plugin.ts";

/** A schedule's id: random, and the public half of its webhook address. */
export const ScheduleId = str({ pattern: "^[A-Za-z0-9_-]{16}$" });

export const Name = str({ min: 1, max: 80, pattern: "^[^\\r\\n]*\\S[^\\r\\n]*$" });
export const Prompt = str({ min: 1, max: 20_000, pattern: "\\S" });
const Zone = str({ min: 1, max: 64 });

/** When a schedule runs, read on the clock of its zone. Days are 0 (Sunday) to 6. */
export const When = union([
	obj({ kind: lit("once"), at: EpochMs }),
	obj({ kind: lit("every"), minutes: int({ min: 1, max: 60 * 24 * 365 }) }),
	obj({ kind: lit("weekly"), time: str({ max: 5 }), days: arr(int({ min: 0, max: 6 }), { min: 1, max: 7 }) }),
	obj({ kind: lit("cron"), expression: str({ min: 9, max: 200 }) }),
	obj({ kind: lit("webhook"), signed: bool() }),
]);
export type When = Static<typeof When>;

/** Where a run goes: a new session in a place, or one session that is there already. */
export const Target = union([
	obj({ kind: lit("new"), workspace: WorkspaceId }),
	obj({ kind: lit("session"), session: SessionId }),
]);
export type Target = Static<typeof Target>;

/** What a person sets. `id` left out makes a new one. */
export const Draft = obj({ name: Name, prompt: Prompt, when: When, zone: Zone, target: Target });
export type Draft = Static<typeof Draft>;

/**
 * Where a run stands. `starting`: decided, its prompt not delivered yet. `waiting`: its session asks something.
 * `skipped`, `refused` and `missed` started nothing.
 */
export const RunState = oneOf("starting", "running", "waiting", "done", "failed", "skipped", "refused", "missed");
export type RunState = Static<typeof RunState>;

/** Why a run went as it did, for the page to say in words. */
export const RunNote = oneOf("", "busy", "budget", "place", "send", "own", "error", "stale", "gone", "long");
export type RunNote = Static<typeof RunNote>;

export const Run = obj({
	id: str(),
	at: EpochMs,
	trigger: oneOf("time", "late", "hand", "webhook"),
	state: RunState,
	note: RunNote,
	/** The error's words, for `error`. */
	detail: str(),
	/** The session it went to, where the reader can open it. */
	session: opt(SessionId),
});
export type Run = Static<typeof Run>;

export const Schedule = obj({
	id: ScheduleId,
	name: str(),
	when: When,
	zone: str(),
	enabled: bool(),
	/** Paused by the plugin: its maker lost the right to do this. */
	stopped: bool(),
	next: opt(EpochMs),
	madeBy: union([
		obj({ kind: lit("person"), name: str(), you: bool() }),
		obj({ kind: lit("agent"), session: SessionId, name: opt(str()) }),
	]),
	target: Target,
	/** The place's or session's name, where the reader sees it. */
	targetName: opt(str()),
	/** Whether the reader may edit and run it, not only pause and delete it. */
	edits: bool(),
	/** What it says to the agent, for those who may edit it. */
	prompt: opt(str()),
	runs: arr(Run),
});
export type Schedule = Static<typeof Schedule>;

/** A webhook's address (a path on this Pi) and signing secret: answered once, when made. */
export const Hook = obj({ path: str(), secret: opt(str()) });
export type Hook = Static<typeof Hook>;

const ById = obj({ id: ScheduleId });

/** The Schedules page: one thing in Pi, so that the coding app lists it in its sidebar and opens it beside that, as it does a document. */
export const SchedulesPageKind = schedulesPlugin.thing("page", {
	version: 1,
	seed: { name: "Schedules", input: {} },
	input: obj({}),
	ticks: { read: { label: messages.message("tickRead"), atLeast: viewer, for: "people", gives: [] } },
});

/** Where the page is, for its links: the thing's id, empty until it is made. */
export const SchedulesPlace = schedulesPlugin.remote("place", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { thing: str<ThingId>() },
});

/** The page's object, for people. */
export const ScheduleBook = schedulesPlugin.remote("book", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** Rises with every change of a schedule or a run: the page reads `list` again. */
	state: { revision: int() },
	methods: {
		list: method(obj({}), arr(Schedule)),
		save: method(obj({ id: opt(ScheduleId), draft: Draft }), obj({ id: ScheduleId, hook: opt(Hook) })),
		enable: method(obj({ id: ScheduleId, on: bool() }), obj({})),
		remove: method(ById, obj({})),
		run: method(ById, obj({})),
		/** A new address, and a new secret where it is signed. The old ones stop working at once. */
		rotate: method(ById, Hook),
	},
});

/** The agents' object: the schedules their session made, and nothing else. */
export const AgentSchedules = schedulesPlugin.remote("agent-schedules", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		list: method(obj({}), arr(Schedule)),
		save: method(obj({ id: opt(ScheduleId), draft: Draft }), Schedule),
		enable: method(obj({ id: ScheduleId, on: bool() }), Schedule),
		remove: method(ById, obj({})),
		run: method(ById, obj({})),
	},
});

export const SCHEDULE_SWITCHES = ["list", "create", "update", "delete", "run"] as const;

/** The agents' tools (`local__schedules__tools__create`), one switch each. */
export const ScheduleToolsKind = schedulesPlugin.thing("tools", toolSwitches(SCHEDULE_SWITCHES, "Schedules"));
