// `ScheduleStore`. What must hold together is one commit: a due time becomes a run and the schedule moves on, so a
// crash between the two can neither lose a run nor start it twice. A run's id is its schedule and its due time.

import {
	and,
	bool,
	EpochMs,
	eq,
	type FacetHost,
	int,
	json,
	lt,
	type PiRoamPrincipal,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { Maker, NEVER, type RunRow, type ScheduleRow, ScheduleStore } from "./contract.server.ts";
import type { RunNote, RunState } from "./contract.ts";
import { Draft } from "./contract.ts";
import {
	AGENT_STARTS_PER_HOUR,
	CATCH_UP_MS,
	HOOK_PER_HOUR,
	HOOK_PER_MINUTE,
	HOOK_REMEMBERED_MS,
	HOUR,
	LATE_MS,
	MAX_BY_AGENTS,
	MAX_PER_PERSON,
	MAX_PER_SESSION,
	MINUTE,
	RUNS_KEPT,
} from "./limits.ts";
import { schedulesPlugin } from "./plugin.ts";
import { newestMissed, nextRun } from "./when.ts";

const Schedules = schedulesPlugin.table("schedules", {
	version: 1,
	columns: {
		id: str(),
		maker: json(Maker, { version: 1 }),
		draft: json(Draft, { version: 1 }),
		enabled: bool(),
		stopped: bool(),
		nextAt: EpochMs,
		createdAt: EpochMs,
		hookHash: str(),
		secretToken: str(),
	},
	key: ["id"],
	indexes: { by_next: ["nextAt", "id"] },
});

const Runs = schedulesPlugin.table("runs", {
	version: 1,
	columns: {
		id: str(),
		schedule: str(),
		at: EpochMs,
		trigger: str<RunRow["trigger"]>(),
		state: str<RunState>(),
		note: str<RunNote>(),
		detail: str(),
		session: str(),
		tries: int(),
		sentAt: EpochMs,
		payload: str(),
		/** Not settled: what the engine still works on. */
		open: bool(),
		/** Started for an agent: what the hourly total counts, also after the schedule is deleted. */
		agents: bool(),
	},
	key: ["id"],
	indexes: { by_schedule: ["schedule", "at", "id"], by_open: ["open", "at", "id"], by_agents: ["agents", "at", "id"] },
});

const Deliveries = schedulesPlugin.table("deliveries", {
	version: 1,
	columns: { schedule: str(), key: str(), at: EpochMs },
	key: ["schedule", "key"],
	indexes: { by_age: ["schedule", "at", "key"] },
});

const OPEN: ReadonlySet<RunState> = new Set(["starting", "running", "waiting"]);
const ALL = 10_000;

/** Whether an open run holds up the next: one waiting for an answer does so only in the session both would share. */
export function holdsUp(run: Pick<RunRow, "state">, target: Draft["target"]): boolean {
	return run.state === "starting" || run.state === "running" || (run.state === "waiting" && target.kind === "session");
}

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ScheduleStore, (_params, self) => {
		const schedules = self.table(Schedules);
		const runs = self.table(Runs);
		const deliveries = self.table(Deliveries);
		const revision = self.writable(0);
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		const write = async <T>(fn: (tx: Tx) => Promise<T>, ctx: Parameters<typeof self.tx>[1]): Promise<T> => {
			const result = await self.tx(fn, ctx);
			revision.set(revision.value + 1);
			return result;
		};
		const rowOf = (row: Omit<ScheduleRow, "id"> & { id: string }): ScheduleRow => row;
		const runOf = ({ open: _open, agents: _agents, ...row }: RunRow & { open: boolean; agents: boolean }): RunRow =>
			row;
		const putRun = (tx: Tx, row: RunRow, agents: boolean) =>
			tx.put(runs, { ...row, open: OPEN.has(row.state), agents });
		const newest = (schedule: string) =>
			query(Runs)
				.where((row) => eq(row.schedule, schedule))
				.orderBy((row) => row.at, "desc")
				.orderBy((row) => row.id, "desc");
		const recent = async (tx: Tx, schedule: string) =>
			(await tx.page(runs, newest(schedule), HOOK_PER_HOUR + RUNS_KEPT)).items;
		const busy = async (tx: Tx, { id, draft }: ScheduleRow) => {
			const open = query(Runs)
				.where((row) => and(eq(row.open, true)))
				.orderBy((row) => row.at, "asc");
			return (await tx.page(runs, open, ALL)).items.some((run) => run.schedule === id && holdsUp(run, draft.target));
		};
		const overBudget = async (tx: Tx, { maker }: ScheduleRow, now: number) => {
			if (maker.kind !== "agent") return false;
			const last = query(Runs)
				.where((row) => eq(row.agents, true))
				.orderBy((row) => row.at, "desc");
			const found = (await tx.page(runs, last, AGENT_STARTS_PER_HOUR)).items;
			return found.length === AGENT_STARTS_PER_HOUR && found.at(-1)!.at > now - HOUR;
		};
		/** Drops old runs. The last hour's stay: they are what the limits count. */
		const prune = async (tx: Tx, schedule: string, now: number) => {
			for (const run of (await tx.page(runs, newest(schedule), ALL)).items.slice(RUNS_KEPT))
				if (!run.open && run.at < now - HOUR) tx.delete(runs, { id: run.id });
		};
		return {
			revision: self.derive([revision], ([value]) => value),
			all: (_args, ctx) =>
				self.tx(async (tx) => {
					const every = query(Schedules).orderBy((row) => row.id, "asc");
					return (await tx.page(schedules, every, ALL)).items.map(rowOf);
				}, ctx),
			get: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(schedules, { id })) ?? null, ctx),
			add: ({ row }, ctx) =>
				write(async (tx) => {
					const every = query(Schedules).orderBy((one) => one.id, "asc");
					const { items } = await tx.page(schedules, every, ALL);
					const same = items.filter(({ maker }) => maker.kind === row.maker.kind);
					const own = same.filter(({ maker }) => maker.id === row.maker.id).length;
					if (own >= (row.maker.kind === "agent" ? MAX_PER_SESSION : MAX_PER_PERSON)) return false;
					if (row.maker.kind === "agent" && same.length >= MAX_BY_AGENTS) return false;
					tx.put(schedules, row);
					return true;
				}, ctx),
			replace: ({ row }, ctx) =>
				write(async (tx) => {
					if ((await tx.get(schedules, { id: row.id })) === undefined) return false;
					tx.put(schedules, row);
					return true;
				}, ctx),
			enable: ({ id, on, now, stopped }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(schedules, { id });
					if (row === undefined) return null;
					const { when, zone } = row.draft;
					// Times that passed while it was paused were not missed: it goes on from now.
					const nextAt = on ? ((nextRun(when, zone, now, now) ?? NEVER) as EpochMs) : NEVER;
					tx.put(schedules, { ...row, enabled: on, stopped: !on && stopped, nextAt });
					return null;
				}, ctx),
			setHook: ({ id, hookHash, secretToken }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(schedules, { id });
					if (row !== undefined) tx.put(schedules, { ...row, hookHash, secretToken });
					return null;
				}, ctx),
			remove: ({ id }, ctx) =>
				write(async (tx) => {
					tx.delete(schedules, { id });
					tx.deleteWhere(deliveries, (row) => eq(row.schedule, id));
					// Runs under way are followed to their end, an agent's still count: `sweep` drops them later.
					tx.deleteWhere(runs, (row) => and(eq(row.schedule, id), eq(row.open, false), eq(row.agents, false)));
					return null;
				}, ctx),
			sweep: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const every = query(Schedules).orderBy((row) => row.id, "asc");
					const kept = new Set((await tx.page(schedules, every, ALL)).items.map(({ id }) => id));
					const closed = query(Runs)
						.where((row) => and(eq(row.open, false), lt(row.at, (now - HOUR) as EpochMs)))
						.orderBy((row) => row.at, "asc");
					for (const run of (await tx.page(runs, closed, ALL)).items)
						if (!kept.has(run.schedule)) tx.delete(runs, { id: run.id });
					return null;
				}, ctx),
			claim: async ({ now }, ctx) => {
				const due = await self.tx(async (tx) => {
					const rows = query(Schedules)
						.where((row) => lt(row.nextAt, (now + 1) as EpochMs))
						.orderBy((row) => row.nextAt, "asc");
					return (await tx.page(schedules, rows, 100)).items.map(({ id }) => id);
				}, ctx);
				for (const id of due)
					await write(async (tx) => {
						// Read again: it may have been changed since.
						const row = await tx.get(schedules, { id });
						if (row === undefined || !row.enabled || row.nextAt > now) return;
						const { when, zone, target: _target } = row.draft;
						const late = now - row.nextAt > LATE_MS;
						const run = late ? newestMissed(when, zone, row.nextAt, now - CATCH_UP_MS, now) : row.nextAt;
						const nextAt = (nextRun(when, zone, now, row.nextAt) ?? NEVER) as EpochMs;
						tx.put(schedules, { ...row, nextAt, enabled: nextAt !== NEVER });
						const at = (run ?? row.nextAt) as EpochMs;
						const key = `${id}.${at}`;
						// The clock may have been set back: a due time that ran stays run.
						if ((await tx.get(runs, { id: key })) !== undefined) return;
						const [state, note]: [RunState, RunNote] =
							run === undefined
								? ["missed", ""]
								: (await busy(tx, row))
									? ["skipped", "busy"]
									: (await overBudget(tx, row, now))
										? ["skipped", "budget"]
										: ["starting", ""];
						putRun(
							tx,
							newRun({ id: key, schedule: row.id, at, trigger: late ? "late" : "time", state, note }),
							state === "starting" && row.maker.kind === "agent",
						);
						await prune(tx, id, now);
					}, ctx);
				return null;
			},
			startByHand: ({ id, run, now }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(schedules, { id });
					if (row === undefined) return "gone";
					if (await busy(tx, row)) return "busy";
					if (await overBudget(tx, row, now)) return "budget";
					putRun(
						tx,
						newRun({
							id: `${id}.${run}`,
							schedule: row.id,
							at: now,
							trigger: "hand",
							state: "starting",
							note: "",
						}),
						row.maker.kind === "agent",
					);
					return "started";
				}, ctx),
			deliver: ({ id, run, keys, payload, now }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(schedules, { id });
					if (row === undefined || row.draft.when.kind !== "webhook") return "gone";
					if (!row.enabled) return "paused";
					const since = (now - HOOK_REMEMBERED_MS) as EpochMs;
					for (const key of keys) {
						const seen = await tx.get(deliveries, { schedule: id, key });
						if (seen !== undefined && seen.at >= since) return "duplicate";
					}
					const times = (await recent(tx, id)).filter(({ trigger }) => trigger === "webhook").map(({ at }) => at);
					if (
						times.filter((at) => at > now - HOUR).length >= HOOK_PER_HOUR ||
						times.filter((at) => at > now - MINUTE).length >= HOOK_PER_MINUTE
					)
						return "limited";
					for (const key of keys) tx.put(deliveries, { schedule: id, key, at: now });
					tx.deleteWhere(deliveries, (one) => and(eq(one.schedule, id), lt(one.at, since)));
					putRun(
						tx,
						{
							...newRun({
								id: `${id}.${run}`,
								schedule: row.id,
								at: now,
								trigger: "webhook",
								state: "starting",
								note: "",
							}),
							payload,
						},
						false,
					);
					await prune(tx, id, now);
					return "accepted";
				}, ctx),
			runs: ({ id }, ctx) =>
				self.tx(async (tx) => (await tx.page(runs, newest(id), RUNS_KEPT)).items.map(runOf), ctx),
			open: (_args, ctx) =>
				self.tx(async (tx) => {
					const open = query(Runs)
						.where((row) => eq(row.open, true))
						.orderBy((row) => row.at, "asc");
					return (await tx.page(runs, open, ALL)).items.map(runOf);
				}, ctx),
			putRun: ({ row }, ctx) =>
				write(async (tx) => {
					const before = await tx.get(runs, { id: row.id });
					if (before !== undefined) putRun(tx, row, before.agents);
					return null;
				}, ctx),
		};
	});
}

function newRun(run: Pick<RunRow, "id" | "schedule" | "at" | "trigger" | "state" | "note">): RunRow {
	return { ...run, detail: "", session: "", tries: 0, sentAt: 0 as EpochMs, payload: "" };
}
