import { randomUUID } from "node:crypto";
import {
	allow,
	constant,
	contribute,
	defineFacet,
	deny,
	type SessionId,
	type ThingId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { allowed, type Root, sources } from "./access.ts";
import { AgentEvents, EventBook, EventToolsKind, SWITCHES } from "./contract.ts";
import { serveEngine } from "./engine.ts";
import { eventsPlugin } from "./plugin.ts";
import { connect, serveSources } from "./sources.ts";
import { Store } from "./store.ts";
import { discover } from "./wire.ts";

const switches = eventsPlugin.thingValue(EventToolsKind, "switches", switchesValue(SWITCHES));
async function catalogue(session: SessionId, server: ThingId, r: Root) {
	const source = await allowed(session, server, r);
	if (!source) throw Error("Event source unavailable to this session.");
	try {
		const client = await connect(server, r);
		try {
			const events = await discover(client, r.abortSignal ?? new AbortController().signal);
			return { source, events };
		} finally {
			await client.close();
		}
	} catch {
		throw Error("Cannot list MCP events. Check the source sign-in and that it supports MCP events.");
	}
}
export default defineFacet((host, self) => {
	serveSources(host);
	serveToolSwitches(host, EventToolsKind, SWITCHES, switches);
	serveEngine(host);
	// Keep the listeners alive without any connected page or worker.
	contribute(host, eventsPlugin.id("listeners"), (own) => {
		own.get(Store, {});
	});
	host.serve(
		EventBook,
		(_, __, ___, own) => {
			const store = own.get(Store, {});
			return {
				revision: store.revision,
				list: (_, ctx) => store.list({}, ctx),
				remove: ({ id }, ctx) => store.remove({ id, session: null }, ctx),
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		AgentEvents,
		(_, __, { session }, own) => {
			const store = own.get(Store, {});
			const runtime = own.registry(ServerRuntime);
			const root = <T>(fn: (r: Root) => Promise<T>, ctx: Root) => runtime.value.host.root(fn, ctx);
			return {
				sources: (_, ctx) => root((r) => sources(session, r), ctx),
				discover: ({ server }, ctx) => root(async (r) => (await catalogue(session, server, r)).events, ctx),
				list: async (_, ctx) => (await store.list({}, ctx)).filter((sub) => sub.session === session),
				remove: ({ id }, ctx) => store.remove({ session, id }, ctx),
				subscribe: async ({ name, server, prompt, once = true, arguments: args = {} }, ctx) => {
					if (JSON.stringify(args).length > 8192) throw Error("Event filters are too long.");
					const { source, events } = await root((r) => catalogue(session, server, r), ctx);
					if (!events.some((event) => event.name === name && event.delivery.includes("push")))
						throw Error("Choose a listed event with push delivery.");
					const saved = await store.add(
						{
							id: randomUUID(),
							session,
							server,
							label: source.label,
							name,
							arguments: args,
							once,
							prompt,
							status: "connecting",
							note: "",
							lastAt: 0,
							delivered: 0,
							gap: false,
						},
						ctx,
					);
					// Do not report a subscription as ready before the stream acknowledges it.
					// Waiting is bounded; a slow connection continues independently of this tool.
					const deadline = AbortSignal.timeout(5000);
					while (!deadline.aborted) {
						const revision = store.revision.value;
						const current = (await store.list({}, ctx)).find((row) => row.id === saved.id);
						if (!current) throw Error("Subscription removed");
						if (current.status !== "connecting") return current;
						try {
							await until(store.revision, (n) => n !== revision, withAbortSignal(deadline, ctx));
						} catch (error) {
							if (!deadline.aborted) throw error;
						}
					}
					return saved;
				},
			};
		},
		{
			admit: (_, p) =>
				constant(
					p.kind === "worker" ? allow({ session: p.session }) : deny("Only a session’s own worker can subscribe."),
				),
		},
	);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(Store, {})).remove({ session, id: null }, ctx);
	});
});
