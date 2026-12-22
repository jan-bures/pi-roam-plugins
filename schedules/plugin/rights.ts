// What a schedule's maker may do, asked of the things layer at the moment it matters: when a schedule is saved and
// again before every run. A right taken back in between stops the next run.

import {
	type Ctx,
	callerKeyOf,
	idOf,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Maker } from "./contract.server.ts";
import type { Target } from "./contract.ts";

type Root = Ctx<PiRoamPrincipal>;

const keyOf = (maker: Maker) =>
	callerKeyOf(
		maker.kind === "person"
			? { kind: "person", person: maker.id as PersonId }
			: { kind: "agent", session: maker.id as SessionId },
	);

/** What `maker` is given at `workspace`, on `thing` there or the place itself; undefined for nothing. */
export async function answerAt(maker: Maker, workspace: WorkspaceId, root: Root, thing?: ThingId) {
	const things = await root.get(Things, {});
	return (await things.answerOf({ workspace, thing: thing ?? workspace, callerKey: keyOf(maker) }, root)) ?? undefined;
}

/**
 * Why `maker` may not start work at `target` now; undefined when they may. `place`: no session there; `send`: no
 * message to that session; `own`: an agent reaches only its own session this way.
 */
export async function refusalOf(
	maker: Maker,
	target: Target,
	root: Root,
): Promise<"place" | "send" | "own" | undefined> {
	if (target.kind === "new") {
		const answer = await answerAt(maker, target.workspace, root);
		if (answer?.makes?.includes(SessionWorkspace.name) !== true) return "place";
		// A session whose agent made the schedule must still be there itself, not archived.
		return maker.kind === "agent" && (await answerAt(maker, maker.id as SessionId, root)) === undefined
			? "own"
			: undefined;
	}
	if (maker.kind === "agent")
		return target.session === maker.id && (await answerAt(maker, target.session, root)) !== undefined
			? undefined
			: "own";
	const agent = await agentOf(target.session, root);
	if (agent === undefined) return "send";
	const answer = await answerAt(maker, target.session, root, agent);
	return answer?.ticks.includes("send") === true ? undefined : "send";
}

/** The agent thing of `session`; undefined when it is archived, gone or no session. */
async function agentOf(session: SessionId, root: Root): Promise<ThingId | undefined> {
	try {
		const things = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		try {
			// The list is sent only while followed: one look, then let go.
			const listed = await things.list.watch(root);
			await listed.stop();
			const row = listed.value.rows.find((one) => idOf(AgentKind, one) !== undefined);
			return row?.thing;
		} finally {
			things.release();
		}
	} catch (error) {
		if (isChordError(error, "forbidden") || isChordError(error, "gone")) return undefined;
		throw error;
	}
}
