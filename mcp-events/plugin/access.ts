import {
	type Ctx,
	callerKeyOf,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
	ThingsList,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { EventSourceKind } from "./source.ts";
export type Root = Ctx<PiRoamPrincipal>;

// A delivery runs even when no session worker is alive. Judge the session's rights afresh,
// never with the permissions of the person who added the server.
export async function sources(session: SessionId, root: Root) {
	const callerKey = callerKeyOf({ kind: "agent", session });
	const things = await root.get(Things, {});
	if (!(await things.answerOf({ workspace: session, thing: session, callerKey }, root))) return [];
	const held = await root.get(ThingsList, { workspace: session, kind: EventSourceKind.name, from: "" });
	const list = await held.list.watch(root);
	try {
		const result = [];
		for (const row of list.value.rows) {
			if (row.blocked !== null || !row.available || row.kind !== EventSourceKind.name) continue;
			const rights = await things.answerOf({ workspace: session, thing: row.thing, callerKey }, root);
			if (rights?.ticks.includes("use")) result.push({ server: row.thing, label: row.name });
		}
		return result;
	} finally {
		await list.stop();
	}
}
export async function allowed(session: SessionId, server: ThingId, root: Root) {
	return (await sources(session, root)).find((one) => one.server === server);
}
