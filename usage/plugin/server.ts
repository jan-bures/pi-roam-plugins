// The server side: the owner's view, a session worker's door, and the agents' tool switch.
import {
	allow,
	constant,
	defineFacet,
	deny,
	NO_TIME,
	type PiRoamPrincipal,
	reportError,
	sleep,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, callerKey, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { forAgents, OFF_NOTE, ON_NOTE } from "./agent-words.ts";
import { SessionUsage, USAGE_SWITCHES, Usage, UsagePageKind, UsageToolsKind } from "./contract.ts";
import { Limits, serveLimits } from "./limits.ts";
import { usagePlugin } from "./plugin.ts";
import { serveStore, split, UsageStore } from "./store.ts";

/** How often a held view looks whether a reading is due; a look that finds none asks nobody. */
const LOOK_MS = 60 * 1000;

const Switches = usagePlugin.thingValue(UsageToolsKind, "switches", switchesValue(USAGE_SWITCHES));

export default defineFacet((host) => {
	serveStore(host);
	serveLimits(host);
	// Nothing to serve: what the page shows is `Usage`, below.
	thingServer(host, UsagePageKind, { implement: () => ({}) });
	serveToolSwitches(host, UsageToolsKind, USAGE_SWITCHES, Switches);

	host.serve(
		Usage,
		(_params, _principal, _admitted, self) => {
			const store = self.get(UsageStore, {});
			const limits = self.get(Limits, {});
			const setting = self.liveQuery(store.settings.one, {}, { first: 1 });
			self.onLive(async (ctx) => {
				for (;;) {
					await limits.read({ force: false }, ctx).catch((error: unknown) => {
						if (ctx.abortSignal?.aborted !== true) reportError("usage: reading limits", error, ctx);
					});
					await sleep(LOOK_MS, ctx);
				}
			});
			return {
				on: self.derive([setting], ([{ rows }]) => rows[0]?.on ?? false),
				since: self.derive([setting], ([{ rows }]) => rows[0]?.since ?? NO_TIME),
				plans: limits.plans,
				// Whole: at most a month of hours, a row per model used in one.
				hours: self.list("hours", [[store.hours.all, {}]]).value,
				setOn: async ({ on }, ctx) => {
					await store.setOn({ on }, ctx);
					if (on) await limits.read({ force: false }, ctx);
					else await limits.forget({}, ctx);
					return null;
				},
				refresh: async (_args, ctx) => {
					await limits.read({ force: true }, ctx);
					return null;
				},
			};
		},
		{ admit: admitOwner },
	);

	host.serve(
		SessionUsage,
		(_params, principal, { session }, self) => {
			const store = self.get(UsageStore, {});
			const limits = self.get(Limits, {});
			const things = self.get(Things, {});
			// A session's id is its workspace's.
			const workspace = session as string as WorkspaceId;
			return {
				limits: async (_args, ctx) => {
					if (!(await store.isOn({}, ctx))) return { plans: [], note: OFF_NOTE };
					await limits.read({ force: false }, ctx);
					const plans = [];
					// Only of the providers this session's agents may use.
					for (const plan of limits.plans.value) {
						const answer = await things.answerOf(
							{ workspace, thing: plan.provider, callerKey: callerKey(principal) },
							ctx,
						);
						if (answer?.ticks.includes("use")) plans.push(forAgents(plan, Date.now()));
					}
					return { plans, note: ON_NOTE };
				},
				report: async ({ conversation, ledger }, ctx) => {
					const providers = new Set(ledger.map(({ key }) => split(key).provider).filter((id) => id !== ""));
					const names = await Promise.all(
						[...providers].map(async (provider) => ({
							provider,
							// Its name when it is still there: the ledger may name one long gone.
							name: (await things.nameOf({ thing: provider as ThingId }, ctx).catch(() => null)) ?? "",
						})),
					);
					return store.report({ session, conversation, ledger, names }, ctx);
				},
			};
		},
		{
			admit: (_params, principal: PiRoamPrincipal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("usage: a session's worker only"),
				),
		},
	);
});
