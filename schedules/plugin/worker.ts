// The agents' tools, behind code mode in `local__schedules__tools`. The server decides what they may do; here words
// such as "in two hours" become times.

import {
	agentTool,
	arr,
	bool,
	type Ctx,
	contribute,
	defineFacet,
	described,
	type EpochMs,
	epochNow,
	int,
	invalid,
	lit,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	switchedTools,
	switchesTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	AgentSchedules,
	type Draft,
	Name,
	Prompt,
	RunState,
	SCHEDULE_SWITCHES,
	type Schedule,
	ScheduleId,
	ScheduleToolsKind,
	When,
} from "./contract.ts";
import { schedulesPlugin } from "./plugin.ts";
import { MIN_MINUTES_AGENT } from "./when.ts";
import { formatWall, instantOf, isZone, parseWall, wallAt } from "./zone.ts";

const DESCRIPTION =
	"Schedules: do something later or again and again (“every morning”, “in 2 hours”): list, create, update, delete, run now.";
const INSTRUCTIONS =
	"Only when a person asks for it. A run is a prompt sent with nobody there: write it so that it stands alone. " +
	`Runs are at least ${MIN_MINUTES_AGENT} minutes apart. You see the schedules this session made; people see them all on ` +
	"the Schedules page, where they also set up webhooks. Tell the person when it runs next, with the time zone.";

/** When, as an agent says it. */
const AskedWhen = union([
	obj({ in: described(int({ min: 1, max: 60 * 24 * 365 }), "Once, this many minutes from now.") }),
	obj({ at: described(str({ max: 20 }), "Once, at this local time in `zone`: 2026-03-04T09:00.") }),
	obj({ every: described(int({ min: MIN_MINUTES_AGENT, max: 60 * 24 * 365 }), "Every so many minutes.") }),
	obj({
		time: described(str({ max: 5 }), "Local time in `zone`, HH:MM."),
		days: opt(described(str({ max: 40 }), "Such as `mon,tue`; `weekdays`; left out: every day.")),
	}),
	obj({ cron: described(str({ max: 200 }), "Five cron fields, for anything else: `0 9 1 * *`.") }),
]);

const Shown = obj({
	id: ScheduleId,
	name: str(),
	when: When,
	zone: str(),
	paused: bool(),
	next: opt(described(str(), "The next run, local time in `zone`.")),
	runsIn: union([obj({ newSessionIn: WorkspaceId }), lit("this session")]),
	last: opt(obj({ state: RunState, at: str(), session: opt(SessionId) })),
	prompt: str(),
});

const WhereField = opt(
	described(
		union([WorkspaceId, nul()]),
		`A place (${WORKSPACE_FROM}): each run is a new session there. Left out or null: runs come to this session.`,
	),
);
const ZoneField = opt(
	described(str({ max: 64 }), "An IANA time zone, the person's: Europe/Prague. Left out: the server's own."),
);

export default defineFacet((host, self) => {
	// A registry is read from an object's `self`, so the tools come from an object of their own.
	contribute(host, schedulesPlugin.id("agent-tools"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		switchedTools(
			part,
			ScheduleToolsKind,
			tools(() => runtime.value.session),
		);
	});
	switchesTools(self, ScheduleToolsKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: SCHEDULE_SWITCHES,
		seed: "Schedules",
	});
});

const held = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(AgentSchedules, {});
const name = (verb: (typeof SCHEDULE_SWITCHES)[number]) => agentTool(ScheduleToolsKind.name, verb);
const IdField = described(ScheduleId, `From ${name("list")} or ${name("create")}.`);

function tools(session: () => SessionId) {
	return [
		defineTool({
			name: name("list"),
			description: "Lists the schedules this session made, each with its next and last run.",
			parameters: obj({}),
			structuredOutputSchema: obj({ schedules: described(arr(Shown), "By name.") }),
			replay: "safe",
			execute: async (_args, _api, context) => {
				const rows = await chord(async (ctx) => (await held(ctx)).list({}, ctx), context);
				return answered({ schedules: rows.map(shown) });
			},
		}),
		defineTool({
			name: name("create"),
			description:
				"Makes a schedule: `prompt` is sent to an agent at `when`. It acts with this session's rights, checked at each " +
				`run, and people see that this session made it. At least ${MIN_MINUTES_AGENT} minutes between runs. Answers the ` +
				"schedule with its next run.",
			parameters: obj({
				name: described(Name, "Short, what it does: Check CI."),
				prompt: described(Prompt, "The whole task, for an agent that may know nothing of this conversation."),
				when: AskedWhen,
				zone: ZoneField,
				workspace: WhereField,
			}),
			structuredOutputSchema: Shown,
			execute: async ({ name, prompt, when, zone = serverZone(), workspace }, _api, context) => {
				const draft: Draft = {
					name,
					prompt,
					zone,
					when: whenOf(when, zone),
					target: targetOf(workspace, session()),
				};
				return answered(shown(await chord(async (ctx) => (await held(ctx)).save({ draft }, ctx), context)));
			},
		}),
		defineTool({
			name: name("update"),
			description:
				"Changes a schedule this session made: what is given changes, the rest stays. `paused` pauses it or lets it go " +
				"on. A new `zone` moves its times to that zone.",
			parameters: obj({
				id: IdField,
				name: opt(Name),
				prompt: opt(Prompt),
				when: opt(AskedWhen),
				zone: ZoneField,
				workspace: WhereField,
				paused: opt(bool()),
			}),
			structuredOutputSchema: Shown,
			execute: async ({ id, paused, ...change }, _api, context) =>
				answered(
					shown(
						await chord(async (ctx) => {
							const book = await held(ctx);
							const now = (await book.list({}, ctx)).find((one) => one.id === id);
							if (now === undefined) throw invalid("args", "schedules: this session made no such schedule");
							const zone = change.zone ?? now.zone;
							let after = now;
							if (Object.values(change).some((value) => value !== undefined))
								after = await book.save(
									{
										id,
										draft: {
											name: change.name ?? now.name,
											prompt: change.prompt ?? now.prompt ?? "",
											zone,
											when: change.when === undefined ? now.when : whenOf(change.when, zone),
											target:
												change.workspace === undefined ? now.target : targetOf(change.workspace, session()),
										},
									},
									ctx,
								);
							return paused === undefined ? after : book.enable({ id, on: !paused }, ctx);
						}, context),
					),
				),
		}),
		defineTool({
			name: name("delete"),
			description: "Deletes a schedule this session made. Sessions it started stay.",
			parameters: obj({ id: IdField }),
			structuredOutputSchema: obj({}),
			execute: async ({ id }, _api, context) =>
				answered(await chord(async (ctx) => (await held(ctx)).remove({ id }, ctx), context)),
		}),
		defineTool({
			name: name("run"),
			description:
				"Runs a schedule this session made now, beside its times. A run in this session comes after your current turn: " +
				"end it, don't wait.",
			parameters: obj({ id: IdField }),
			structuredOutputSchema: obj({}),
			execute: async ({ id }, _api, context) =>
				answered(await chord(async (ctx) => (await held(ctx)).run({ id }, ctx), context)),
		}),
	];
}

function targetOf(workspace: WorkspaceId | null | undefined, session: SessionId): Draft["target"] {
	return workspace === undefined || workspace === null ? { kind: "session", session } : { kind: "new", workspace };
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** `asked` as a schedule keeps it. */
function whenOf(asked: Static<typeof AskedWhen>, zone: string, now = epochNow()): When {
	if ("in" in asked) return { kind: "once", at: (now + asked.in * 60_000) as EpochMs };
	if ("every" in asked) return { kind: "every", minutes: asked.every };
	if ("cron" in asked) return { kind: "cron", expression: asked.cron.trim() };
	if ("at" in asked) {
		if (!isZone(zone)) throw invalid("args", "schedules: no such time zone; use an IANA name such as Europe/Prague");
		const wall = parseWall(asked.at);
		if (wall === undefined) throw invalid("args", "schedules: `at` must be a local time such as 2026-03-04T09:00");
		return { kind: "once", at: instantOf(wall, zone) as EpochMs };
	}
	const words =
		asked.days
			?.toLowerCase()
			.split(/[\s,]+/)
			.filter(Boolean) ?? [];
	const days = words.flatMap((word) => {
		if (word === "weekdays") return [1, 2, 3, 4, 5];
		if (word === "weekends") return [0, 6];
		const day = DAYS.indexOf(word.slice(0, 3));
		if (day < 0) throw invalid("args", `schedules: ${JSON.stringify(word)} is no day; use mon, tue, … or weekdays`);
		return [day];
	});
	return {
		kind: "weekly",
		time: asked.time,
		days: days.length === 0 ? [0, 1, 2, 3, 4, 5, 6] : [...new Set(days)].sort(),
	};
}

const serverZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

function shown(schedule: Schedule): Static<typeof Shown> {
	const { id, zone, target, next, runs } = schedule;
	const local = (at: number) => formatWall(wallAt(at, zone));
	const last = runs[0];
	return {
		id,
		name: schedule.name,
		when: schedule.when,
		zone,
		paused: !schedule.enabled,
		...(next === undefined ? {} : { next: local(next) }),
		runsIn: target.kind === "new" ? { newSessionIn: target.workspace } : "this session",
		...(last === undefined
			? {}
			: {
					last: {
						state: last.state,
						at: local(last.at),
						...(last.session === undefined ? {} : { session: last.session }),
					},
				}),
		prompt: schedule.prompt ?? "",
	};
}
