// Everything a person or an agent does with schedules, once for both: `maker` is who asks, taken from the caller's
// principal. A person manages their own schedules and those an agent made in a session they are Editor of; a Pi's owner
// can pause and delete any; an agent manages those of its session. A schedule keeps acting for whoever made it, so only
// someone who could already speak for its maker may change what it does.

import { randomUUID } from "node:crypto";
import {
	type Ctx,
	callerKeyOf,
	type EpochMs,
	forbidden,
	invalid,
	isChordError,
	type KindName,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { hashToken, newToken, OneThing, OwnerAccess, People } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type Maker, NEVER, type RunRow, type ScheduleRow, ScheduleStore } from "./contract.server.ts";
import { type Draft, type Hook, type Run, type Schedule, ScheduleToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { schedulesPlugin } from "./plugin.ts";
import { answerAt, refusalOf } from "./rights.ts";
import { MIN_MINUTES, MIN_MINUTES_AGENT, nextRun, whenProblem } from "./when.ts";

type Root = Ctx<PiRoamPrincipal>;
type Rights = "edit" | "stop" | "none";

/** The webhook route: the id finds the schedule, the token opens it. */
export const HOOK_ROUTE = schedulesPlugin.route("hook/:id/:token");
const hookPath = (id: string, token: string) => schedulesPlugin.route(`hook/${id}/${token}`);

async function rightsOver(row: ScheduleRow, maker: Maker, root: Root): Promise<Rights> {
	if (row.maker.kind === maker.kind && row.maker.id === maker.id) return "edit";
	if (maker.kind === "agent") return "none";
	if (row.maker.kind === "agent") {
		const answer = await answerAt(maker, row.maker.id as SessionId, root);
		// Rename is an Editor's: people who configure that session's agent may write to it as well.
		if (answer?.ticks.includes("rename") === true) return "edit";
	}
	const access = await root.get(OwnerAccess, {
		callerKey: callerKeyOf({ kind: "person", person: maker.id as PersonId }),
	});
	return access.owner.value ? "stop" : "none";
}

/** The schedule `id` for `maker` with at least `needs`; one they can't see is refused like one that isn't there. */
async function rowFor(maker: Maker, id: string, needs: "edit" | "stop", root: Root): Promise<ScheduleRow> {
	const row = await (await root.get(ScheduleStore, {})).get({ id }, root);
	const rights = row === null ? "none" : await rightsOver(row, maker, root);
	if (row === null || rights === "none")
		throw forbidden("schedules: no such schedule of yours", { message: messages.message("noSchedule") });
	if (needs === "edit" && rights !== "edit")
		throw forbidden("schedules: only its maker may change or run it", { message: messages.message("notYours") });
	return row;
}

export async function list(maker: Maker, root: Root): Promise<Schedule[]> {
	const store = await root.get(ScheduleStore, {});
	const shown: Schedule[] = [];
	const rows = await store.all({}, root);
	for (const row of rows.sort((a, b) => a.draft.name.localeCompare(b.draft.name))) {
		const rights = await rightsOver(row, maker, root);
		if (rights !== "none") shown.push(await view(row, maker, rights, root));
	}
	return shown;
}

export async function one(maker: Maker, id: string, root: Root): Promise<Schedule> {
	return view(await rowFor(maker, id, "stop", root), maker, "edit", root);
}

async function view(row: ScheduleRow, reader: Maker, rights: Rights, root: Root): Promise<Schedule> {
	const { id, draft, enabled, stopped, nextAt } = row;
	const nameOf = async (workspace: WorkspaceId) => (await answerAt(reader, workspace, root))?.name;
	const targetName = await nameOf(draft.target.kind === "new" ? draft.target.workspace : draft.target.session);
	const runs: Run[] = [];
	for (const run of await (await root.get(ScheduleStore, {})).runs({ id }, root)) {
		const session = run.session as SessionId;
		const seen = run.session !== "" && (await nameOf(session)) !== undefined;
		runs.push({
			id: run.id,
			at: run.at,
			trigger: run.trigger,
			state: run.state,
			note: run.note,
			detail: rights === "edit" ? run.detail : "",
			...(seen ? { session } : {}),
		});
	}
	return {
		id,
		name: draft.name,
		when: draft.when,
		zone: draft.zone,
		enabled,
		stopped,
		...(enabled && nextAt !== NEVER ? { next: nextAt } : {}),
		madeBy: await madeBy(row.maker, reader, root),
		target: draft.target,
		...(targetName === undefined ? {} : { targetName }),
		edits: rights === "edit",
		...(rights === "edit" ? { prompt: draft.prompt } : {}),
		runs,
	};
}

async function madeBy(maker: Maker, reader: Maker, root: Root): Promise<Schedule["madeBy"]> {
	if (maker.kind === "person") {
		const named = await (await root.get(People, {})).named({ person: maker.id as PersonId }, root);
		return { kind: "person", name: named?.name ?? "", you: reader.kind === "person" && reader.id === maker.id };
	}
	const session = maker.id as SessionId;
	const name = (await answerAt(reader, session, root))?.name;
	return { kind: "agent", session, ...(name === undefined ? {} : { name }) };
}

/** Makes a schedule of `asked`'s, or changes `id`. Its maker's rights are checked, whoever changes it. */
export async function save(
	asked: Maker,
	{ id, draft }: { readonly id?: string | undefined; readonly draft: Draft },
	now: EpochMs,
	root: Root,
): Promise<{ id: string; hook?: Hook }> {
	const store = await root.get(ScheduleStore, {});
	const before = id === undefined ? undefined : await rowFor(asked, id, "edit", root);
	const maker = before?.maker ?? asked;
	const { when, zone, target } = draft;
	// The address and the secret are shown once; an agent's answer is kept in its transcript.
	if (asked.kind === "agent" && (when.kind === "webhook" || before?.draft.when.kind === "webhook"))
		throw forbidden("schedules: webhooks are set up by a person on the Schedules page, never by an agent");
	const sameTimes =
		before !== undefined && before.draft.zone === zone && JSON.stringify(before.draft.when) === JSON.stringify(when);
	if (!sameTimes) {
		const least = maker.kind === "agent" ? MIN_MINUTES_AGENT : MIN_MINUTES;
		const problem = whenProblem(when, zone, now, least);
		if (problem !== undefined)
			throw invalid("args", `schedules: ${PROBLEMS[problem](least)}`, {
				message: messages.message("whenProblem", problem, least),
			});
	}
	const refusal = await refusalOf(maker, target, root);
	if (refusal !== undefined)
		throw forbidden(`schedules: ${REFUSALS[refusal]}`, { message: messages.message("refused", refusal) });

	// A finished "once" given a new time starts over; a paused schedule stays paused.
	const enabled = before === undefined || before.enabled || (before.draft.when.kind === "once" && !sameTimes);
	const row: ScheduleRow = {
		id: before?.id ?? newToken(12),
		maker,
		draft: { ...draft, name: draft.name.trim() },
		enabled,
		stopped: before?.stopped === true && !enabled,
		nextAt: sameTimes ? before.nextAt : enabled ? ((nextRun(when, zone, now, now) ?? NEVER) as EpochMs) : NEVER,
		createdAt: before?.createdAt ?? now,
		hookHash: when.kind === "webhook" ? (before?.hookHash ?? "") : "",
		secretToken: before?.secretToken ?? "",
	};
	const written = before === undefined ? await store.add({ row }, root) : await store.replace({ row }, root);
	if (!written)
		throw forbidden(
			before === undefined ? "schedules: too many schedules; delete one first" : "schedules: it was deleted",
			{ message: messages.message(before === undefined ? "tooMany" : "noSchedule") },
		);
	if (when.kind !== "webhook") {
		await dropSecret(row.secretToken, root);
		if (row.secretToken !== "") await store.setHook({ id: row.id, hookHash: "", secretToken: "" }, root);
		return { id: row.id };
	}
	// A new address too when signing is turned on or off: the old one was given out for the other way.
	const signing = before?.draft.when.kind === "webhook" && before.draft.when.signed === when.signed;
	return { id: row.id, ...(signing && row.hookHash !== "" ? {} : { hook: await newHook(row, root) }) };
}

const PROBLEMS = {
	zone: () => "no such time zone; use an IANA name such as Europe/Prague",
	past: () => "that time has passed",
	often: (least: number) => `runs must be at least ${least} minutes apart`,
	time: () => "the time must be HH:MM, 24 hours",
	days: () => "choose at least one day",
	cron: () => "not a cron line of five fields (minute hour day month weekday)",
	never: () => "that never happens",
} as const;

const REFUSALS = {
	place: "its maker may not make sessions in that place",
	send: "its maker may not send messages to that session, or it is archived",
	own: "an agent's schedule runs in new sessions or in its own session only, while that session is not archived",
} as const;

async function newHook(row: ScheduleRow, root: Root): Promise<Hook> {
	const token = newToken();
	const signed = row.draft.when.kind === "webhook" && row.draft.when.signed;
	const secret = signed ? newToken() : undefined;
	let secretToken = "";
	if (secret !== undefined) {
		const thing = await secretsThing(root);
		secretToken = await (await root.get(Secrets, {})).put({ thing, value: new TextEncoder().encode(secret) }, root);
	}
	const store = await root.get(ScheduleStore, {});
	await store.setHook({ id: row.id, hookHash: hashToken(token), secretToken }, root);
	await dropSecret(row.secretToken, root);
	return { path: hookPath(row.id, token), ...(secret === undefined ? {} : { secret }) };
}

export async function rotate(maker: Maker, id: string, root: Root): Promise<Hook> {
	const row = await rowFor(maker, id, "edit", root);
	if (row.draft.when.kind !== "webhook") throw invalid("args", "schedules: it has no webhook");
	return newHook(row, root);
}

/** Pi's vault keeps a secret for a thing: ours is the plugin's one thing. */
export async function secretsThing(root: Root) {
	const { thing } = await root.get(OneThing, { kind: ScheduleToolsKind.name as KindName });
	// Empty for a moment at the plugin's first start, while it is made.
	return until(thing, (id) => id !== "", root);
}

async function dropSecret(token: string, root: Root): Promise<void> {
	if (token === "") return;
	await (await root.get(Secrets, {})).remove({ thing: await secretsThing(root), token }, root);
}

export async function enable(maker: Maker, id: string, on: boolean, now: EpochMs, root: Root): Promise<void> {
	const row = await rowFor(maker, id, on ? "edit" : "stop", root);
	if (on && nextRun(row.draft.when, row.draft.zone, now, now) === undefined && row.draft.when.kind !== "webhook")
		throw invalid("args", "schedules: its time has passed; give it a new one", {
			message: messages.message("whenProblem", "past", 0),
		});
	await (await root.get(ScheduleStore, {})).enable({ id, on, now, stopped: false }, root);
}

export async function remove(maker: Maker, id: string, root: Root): Promise<void> {
	await forget(await rowFor(maker, id, "stop", root), root);
}

/** Removes `row` with its secret. */
export async function forget(row: ScheduleRow, root: Root): Promise<void> {
	await (await root.get(ScheduleStore, {})).remove({ id: row.id }, root);
	await dropSecret(row.secretToken, root);
}

export async function runNow(maker: Maker, id: string, now: EpochMs, root: Root): Promise<void> {
	const row = await rowFor(maker, id, "edit", root);
	if (row.draft.when.kind === "webhook")
		throw invalid("args", "schedules: a webhook's run needs its request", { message: messages.message("noHookRun") });
	const started = await (await root.get(ScheduleStore, {})).startByHand({ id, run: randomUUID(), now }, root);
	if (started !== "started")
		throw forbidden(`schedules: ${STARTS[started]}`, { message: messages.message("notStarted", started) });
}

const STARTS = {
	busy: "its last run is still under way",
	budget: "agents' schedules started too many runs this hour",
	gone: "it was deleted",
} as const;

/** Whether `error` says no, as against not now. */
export function isRefusal(error: unknown): boolean {
	return isChordError(error, "forbidden") || isChordError(error, "gone") || isChordError(error, "invalid");
}

export type { RunRow };
