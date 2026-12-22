// Who may do what here: the machine rule on This device, as terminals have it. A person with Use there in the session
// (its editors) acts, one with Read alone watches, and the session's agents need Work.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Ctx,
	constant,
	deny,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { type MachineAccess, type MachineId, Machines, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, givesTo, OneThing } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

type Present = Admission<Record<string, never>>;

const PRESENT: Present = allow({});
const NOT_HERE: Present = deny("browser: not present in this session", messages.message("notPresent"));
const NOT_ITS_WORKER: Present = deny("browser: a session's own agents only");

/** A person present in the session. */
export function admitPerson(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Present> {
	if (principal.kind !== "person") return constant(NOT_HERE);
	return self.derive([givesTo(self, session, callerOfPrincipal(principal))], ([given]) =>
		Object.hasOwn(given, session) ? PRESENT : NOT_HERE,
	);
}

/** The session's own worker, while its agents are present there. */
export function admitWorker(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Present> {
	if (principal.kind !== "worker" || principal.session !== session) return constant(NOT_ITS_WORKER);
	return self.derive([givesTo(self, session, { kind: "agent", session })], ([given]) =>
		Object.hasOwn(given, session) ? PRESENT : NOT_ITS_WORKER,
	);
}

export type Followed = {
	readonly access: MachineAccess;
	/** Calls `changed` once, when the access is another one or can't be followed any more. */
	onChange(changed: (now: MachineAccess | "unknown") => void): void;
	stop(): void;
};

/** The calling person's access to This device in `session`, followed until stopped. */
export async function followAccess(session: SessionId, ctx: Ctx): Promise<Followed> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	let machines: Reference<typeof Machines>;
	try {
		machines = await ctx.get(Machines, { workspace: session });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return NONE;
		throw error;
	}
	const watch = await machines.machines.watch(ctx).catch((error: unknown) => {
		machines.release();
		throw error;
	});
	const accessIn = (rows: readonly { readonly machine: MachineId; readonly access: MachineAccess }[]) =>
		rows.find(({ machine }) => machine === device)?.access ?? "none";
	const access = accessIn(watch.value.rows);
	return {
		access,
		onChange: (changed) => {
			watch.start(async (call) => {
				// A failed read keeps the last value, which can't tell an access that was taken away.
				const now = call.kind === "failed" ? "unknown" : accessIn(call.value.rows);
				if (now !== access) changed(now);
			});
			void watch.closed.then((ended) => {
				if (ended.kind !== "stopped") changed("unknown");
			});
		},
		stop: () => {
			void watch.stop();
			machines.release();
		},
	};
}

const NONE: Followed = { access: "none", onChange: () => {}, stop: () => {} };
