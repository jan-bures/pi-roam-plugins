// The one loop that runs schedules: turn what is due into runs, deliver the runs' prompts, follow them to their end.
//
// A run is written down before anything starts, and its session before its prompt is sent. After a crash the engine
// takes up where the rows say: the prompt's request id is the run's, which a session takes once, so sending again is
// safe; a session made and not written down is left empty, its agent never asked anything.

import {
	type Ctx,
	contribute,
	type EpochMs,
	type FacetHost,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	sleep,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { isRefusal } from "./book.ts";
import { Clocks, type RunRow, type ScheduleRow, ScheduleStore } from "./contract.server.ts";
import { CATCH_UP_MS, HOUR, MAX_RUN_MS, MAX_TRIES, STARTS_AT_ONCE } from "./limits.ts";
import { schedulesPlugin } from "./plugin.ts";
import { refusalOf } from "./rights.ts";
import { promptWithPayload } from "./webhook.ts";
import { formatWall, wallAt } from "./zone.ts";

type Root = Ctx<PiRoamPrincipal>;

/** A session says it works a moment after it got its prompt; "idle" sooner than this says nothing yet. */
const SETTLE_MS = 20_000;

export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, schedulesPlugin.id("engine"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const clock = self.registry(Clocks);
		const store = self.get(ScheduleStore, {});
		const starting = new Map<string, Promise<void>>();
		self.onLive(async (ctx) => {
			await sleep(clock.value.startMs, ctx);
			let ended = false;
			let swept = 0;
			let again = false;
			let running = false;
			const asServer = <T>(fn: (root: Root) => Promise<T>) => runtime.value.host.root(fn, ctx);
			const pass = async () => {
				await asServer(async (root) => {
					const rows = await root.get(ScheduleStore, {});
					const now = clock.value.now();
					if (now - swept > HOUR) {
						swept = now;
						await rows.sweep({ now }, root);
					}
					await rows.claim({ now }, root);
					for (const run of await rows.open({}, root)) {
						if (run.state !== "starting") await follow(run, clock.value.now(), root);
						else if (!starting.has(run.id) && starting.size < STARTS_AT_ONCE)
							starting.set(
								run.id,
								asServer((own) => start(run, clock.value.now(), own))
									.catch((error: unknown) => {
										if (!ended) console.error("schedules: a run could not be started", error);
									})
									.finally(() => {
										starting.delete(run.id);
										void kick();
									}),
							);
					}
				});
			};
			/** One pass at a time; a change during one asks for another. */
			const kick = async () => {
				if (ended) return;
				again = true;
				if (running) return;
				running = true;
				try {
					while (again && !ended) {
						again = false;
						await pass();
					}
				} catch (error) {
					if (!ended) console.error("schedules: a pass failed; trying again shortly", error);
				} finally {
					running = false;
				}
			};
			const changes = await store.revision.watch(ctx);
			changes.start(async () => void kick());
			const timer = setInterval(() => void kick(), clock.value.tickMs);
			timer.unref();
			void kick();
			try {
				await untilAborted(ctx);
			} finally {
				ended = true;
				clearInterval(timer);
				await changes.stop();
			}
		});
	});
}

/** Delivers `run`'s prompt: its maker's rights now, its session, then the prompt. */
async function start(run: RunRow, now: EpochMs, root: Root): Promise<void> {
	const store = await root.get(ScheduleStore, {});
	const put = (change: Partial<RunRow>) => store.putRun({ row: { ...run, ...change } }, root);
	const schedule = await store.get({ id: run.schedule }, root);
	if (schedule === null) return void (await put({ state: "failed", note: "gone", payload: "" }));
	if (now - run.at > CATCH_UP_MS) return void (await put({ state: "missed", note: "stale", payload: "" }));
	const { maker, draft } = schedule;
	const refused = async (change: Pick<RunRow, "note" | "detail">) => {
		await put({ state: "refused", payload: "", ...change });
		// It would be refused every time: paused, for its maker to see and settle.
		await store.enable({ id: schedule.id, on: false, now, stopped: true }, root);
	};
	const refusal = await refusalOf(maker, draft.target, root);
	if (refusal !== undefined) return refused({ note: refusal, detail: "" });
	let session = run.session;
	try {
		if (session === "") {
			session =
				draft.target.kind === "session"
					? draft.target.session
					: await newSession(schedule, run, draft.target, root);
			await put({ session });
		}
		await (await root.get(SessionControl, { session: session as SessionId })).send(
			{
				text: textOf(schedule, run),
				author: { kind: "plugin", plugin: schedulesPlugin.name, name: draft.name },
				requestId: run.id,
				whenBusy: "followUp",
			},
			root,
		);
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		const detail = (error instanceof Error ? error.message : String(error)).slice(0, 300);
		if (isRefusal(error)) return refused({ note: "error", detail });
		const tries = run.tries + 1;
		const over = tries >= MAX_TRIES;
		await put({
			session,
			tries,
			detail,
			...(over ? { state: "failed" as const, note: "error" as const, payload: "" } : {}),
		});
		return;
	}
	await put({ session, state: "running", sentAt: now, payload: "" });
}

async function newSession(
	{ maker, draft }: ScheduleRow,
	run: RunRow,
	target: Extract<ScheduleRow["draft"]["target"], { kind: "new" }>,
	root: Root,
): Promise<SessionId> {
	const at = formatWall(wallAt(run.at, draft.zone)).replace("T", " ");
	const { workspace } = await makeWorkspace(
		await root.get(Things, {}),
		SessionWorkspace,
		{
			workspace: target.workspace,
			name: `${draft.name} · ${at}`,
			// Nothing chosen: the place's session defaults decide the model, the folder and who sees it.
			input: {},
			by:
				maker.kind === "person"
					? { kind: "person", person: maker.id as PersonId }
					: { kind: "agent", session: maker.id as SessionId },
		},
		root,
	);
	return sessionOf(workspace);
}

function textOf({ draft }: ScheduleRow, run: RunRow): string {
	return draft.when.kind === "webhook" ? promptWithPayload(draft.prompt, run.payload) : draft.prompt;
}

/** Notes how `run`'s session stands, until it ended. */
async function follow(run: RunRow, now: EpochMs, root: Root): Promise<void> {
	if (now - run.sentAt < SETTLE_MS) return;
	const store = await root.get(ScheduleStore, {});
	const session = run.session as SessionId;
	const [facts] = await (await root.get(Things, {})).factsOf({ rows: [session] }, root);
	const next: Pick<RunRow, "state" | "note"> =
		facts === undefined
			? { state: "done", note: "gone" }
			: facts.attention === "failed"
				? { state: "failed", note: "" }
				: facts.attention === "none"
					? { state: "done", note: "" }
					: now - run.sentAt > MAX_RUN_MS
						? { state: "failed", note: "long" }
						: { state: facts.attention === "needs-you" ? "waiting" : "running", note: "" };
	if (next.state !== run.state) await store.putRun({ row: { ...run, ...next } }, root);
}
