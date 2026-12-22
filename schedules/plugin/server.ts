// The server side: the store, the engine, the webhook route, and one object each for people and agents.

import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, PersonsRemoved, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import * as book from "./book.ts";
import { Clocks, composeClock, type Maker, ScheduleStore } from "./contract.server.ts";
import {
	AgentSchedules,
	SCHEDULE_SWITCHES,
	ScheduleBook,
	SchedulesPageKind,
	SchedulesPlace,
	ScheduleToolsKind,
} from "./contract.ts";
import { serveEngine } from "./engine.ts";
import { serveHookRoute } from "./hook-route.ts";
import { schedulesPlugin } from "./plugin.ts";
import { serveStore } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

const Switches = schedulesPlugin.thingValue(ScheduleToolsKind, "switches", switchesValue(SCHEDULE_SWITCHES));

export default defineFacet((host, self) => {
	host.serve(Clocks, { compose: composeClock });
	serveStore(host);
	serveEngine(host);
	serveHookRoute(host);
	serveToolSwitches(host, ScheduleToolsKind, SCHEDULE_SWITCHES, Switches);

	thingServer(host, SchedulesPageKind, { implement: () => ({}) });
	host.serve(
		SchedulesPlace,
		(_params, _principal, _admitted, own) => ({ thing: own.get(OneThing, { kind: SchedulesPageKind.name }).thing }),
		{ admit: peopleOnly },
	);

	host.serve(
		ScheduleBook,
		(_params, principal, _admitted, own) => {
			const runtime = own.registry(ServerRuntime);
			const clock = own.registry(Clocks);
			const store = own.get(ScheduleStore, {});
			const maker: Maker = { kind: "person", id: principal.kind === "person" ? principal.person : "" };
			const asServer = <T>(fn: (root: Root) => Promise<T>, ctx: Root) => runtime.value.host.root(fn, ctx);
			return {
				revision: store.revision,
				list: (_args, ctx) => asServer((root) => book.list(maker, root), ctx),
				save: (args, ctx) => asServer((root) => book.save(maker, args, clock.value.now(), root), ctx),
				enable: ({ id, on }, ctx) =>
					asServer((root) => book.enable(maker, id, on, clock.value.now(), root).then(nothing), ctx),
				remove: ({ id }, ctx) => asServer((root) => book.remove(maker, id, root).then(nothing), ctx),
				run: ({ id }, ctx) =>
					asServer((root) => book.runNow(maker, id, clock.value.now(), root).then(nothing), ctx),
				rotate: ({ id }, ctx) => asServer((root) => book.rotate(maker, id, root), ctx),
			};
		},
		{ admit: peopleOnly },
	);

	host.serve(
		AgentSchedules,
		(_params, _principal, { session }, own) => {
			const runtime = own.registry(ServerRuntime);
			const clock = own.registry(Clocks);
			const maker: Maker = { kind: "agent", id: session };
			const asServer = <T>(fn: (root: Root) => Promise<T>, ctx: Root) => runtime.value.host.root(fn, ctx);
			return {
				list: (_args, ctx) => asServer((root) => book.list(maker, root), ctx),
				save: (args, ctx) =>
					asServer(async (root) => {
						const { id } = await book.save(maker, args, clock.value.now(), root);
						return book.one(maker, id, root);
					}, ctx),
				enable: ({ id, on }, ctx) =>
					asServer(async (root) => {
						await book.enable(maker, id, on, clock.value.now(), root);
						return book.one(maker, id, root);
					}, ctx),
				remove: ({ id }, ctx) => asServer((root) => book.remove(maker, id, root).then(nothing), ctx),
				run: ({ id }, ctx) =>
					asServer((root) => book.runNow(maker, id, clock.value.now(), root).then(nothing), ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("schedules: a session's agents only"),
				),
		},
	);

	// Who is gone starts nothing: their schedules go too.
	self.contribute(SessionRemoved, (session, ctx) => forgetOf("agent", [session], ctx));
	self.contribute(PersonsRemoved, (persons, ctx) => forgetOf("person", persons, ctx as Root));
});

const peopleOnly = (_params: unknown, principal: PiRoamPrincipal) =>
	constant(principal.kind === "person" ? allow({}) : deny("schedules: the page's, for people"));

const nothing = () => ({});

async function forgetOf(kind: Maker["kind"], ids: readonly (SessionId | PersonId)[], ctx: Root): Promise<void> {
	const rows = await (await ctx.get(ScheduleStore, {})).all({}, ctx);
	for (const row of rows)
		if (row.maker.kind === kind && ids.some((id) => id === row.maker.id)) await book.forget(row, ctx);
}
