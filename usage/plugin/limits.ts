// The plans' limits on the server, one for the Pi: finds the sign-ins, asks Pi for each one's token as any model
// request does, and reads. Nothing is asked while the owner's switch is off.
//
// The token comes from the model provider's own `authorize` (`ModelProvider`, `/v1/providers`), held as the server
// through the things layer; this plugin never sees where it is kept. Asked with no model, `authorize` refuses a
// provider with a configuration of its own (another address, an owner's key), so a token made for another server is
// never sent to these.

import {
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	type FacetHost,
	method,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	PluginError,
	SelectionList,
} from "@earendil-works/pi-roam/v1";
import { builtInKindOf, ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime, serveSelections, thingAs } from "@earendil-works/pi-roam/v1/server";
import { PlanLimits } from "./contract.ts";
import { LIMIT_SOURCES } from "./limit-sources.ts";
import { type FoundPlan, LimitsReader } from "./limits-reader.ts";
import { usagePlugin } from "./plugin.ts";
import { UsageStore } from "./store.ts";

export const Limits = usagePlugin.local("limits", {
	version: 1,
	params: {},
	members: {
		plans: arr(PlanLimits),
		/** Reads what is due (`force`: what a person asked for now). Does nothing while reading is off. */
		read: method(obj({ force: bool() })),
		forget: method(obj({})),
	},
});

/**
 * Every sign-in to a plan in the Pi. Pi's own kinds only, by name: another plugin's provider may call itself
 * "anthropic" with a token of its own.
 */
const Providers = usagePlugin.selection("providers", {
	kinds: LIMIT_SOURCES.map(({ providerType }) => builtInKindOf(providerType)!),
	depth: "everything",
	sort: [],
});

export function serveLimits(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [Providers]);
	host.serve(Limits, (_params, self) => {
		const plans = self.writable<PlanLimits[]>([]);
		const store = self.get(UsageStore, {});
		const runtime = self.registry(ServerRuntime);
		const asProvider = thingAs(self, ModelProvider);
		const reader = new LimitsReader((now) => plans.set(now));

		const find = async (ctx: Ctx<PiRoamPrincipal>): Promise<FoundPlan[]> => {
			const found: FoundPlan[] = [];
			for (const { thing, place, kind, name } of await providers(ctx)) {
				const source = LIMIT_SOURCES.find(({ providerType }) => kind === builtInKindOf(providerType)?.name);
				if (source === undefined) continue;
				const held = await asProvider({ workspace: place, thing }, ctx).catch(() => undefined);
				// Gone meanwhile.
				if (held === undefined) continue;
				const { method: signedInBy, status } = held.info.value;
				if (signedInBy !== source.method) continue;
				found.push({
					provider: thing,
					name,
					source,
					authorize: async () => {
						if (status === "signInAgain") return { problem: "signInAgain" };
						try {
							const authorize = held.authorize;
							if (authorize === undefined) return { problem: "noAuth" };
							const { apiKey, baseUrl } = (await authorize({}, ctx)).auth;
							if (baseUrl !== undefined) return { problem: "configured" };
							return apiKey === undefined || apiKey === "" ? { problem: "noAuth" } : { token: apiKey };
						} catch (error) {
							return { problem: problemOf(error) };
						}
					},
				});
			}
			return found;
		};

		return {
			plans: self.derive([plans], ([now]) => now),
			read: async ({ force }, ctx) => {
				if (!(await store.isOn({}, ctx))) return null;
				// Under the server's own life: whoever asked first may leave while others wait for the same pass.
				await runtime.value.host.root((root) => reader.read(() => find(root), force), BACKGROUND_CONTEXT);
				return null;
			},
			forget: async () => {
				reader.forget();
				return null;
			},
		};
	});
}

/** Every sign-in to a plan with its place, as the server sees them. */
async function providers(ctx: Ctx<PiRoamPrincipal>) {
	const list = await ctx.get(SelectionList, {
		screen: usagePlugin.id("limits"),
		selection: Providers.name,
		workspace: PI_WORKSPACE,
	});
	// A list has a window only while followed.
	const followed = await list.list.watch(ctx);
	followed.start(async () => {});
	try {
		while (list.list.value.moreAfter) await list.more(ctx);
		return list.list.value.rows.map(({ row, parent, kind, name }) => ({
			// A Selection of a thing interface lists its things.
			thing: row as string as ProviderId,
			place: parent,
			kind,
			name,
		}));
	} finally {
		await followed.stop();
	}
}

/** Why `authorize` refused, by its code alone. */
function problemOf(error: unknown): "signInAgain" | "configured" | "noAuth" {
	const code = error instanceof PluginError ? error.code : undefined;
	if (code === "pi.providers.sign-in-again") return "signInAgain";
	return code === "pi.providers.needs-model" ? "configured" : "noAuth";
}
