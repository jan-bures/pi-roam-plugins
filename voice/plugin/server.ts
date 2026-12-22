// The server side: connects a call with the Pi's own OpenAI Codex sign-in. The token comes from the model provider's
// `authorize`, as any model request's does, and never reaches the page. No sound passes here.

import {
	allow,
	bool,
	type Ctx,
	constant,
	defineFacet,
	deny,
	method,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	PluginError,
	reportError,
	SelectionList,
	SessionId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { builtInKindOf, ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, ServerRuntime, serveSelections, thingAs } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { Calls, HangUp, type Refusal, VOICE_SWITCHES, VoiceToolsKind, Wish } from "./contract.ts";
import { dial } from "./dial.ts";
import { voicePlugin } from "./plugin.ts";

const Plans = voicePlugin.selection("plans", {
	kinds: [builtInKindOf("openai-codex")!],
	depth: "everything",
	sort: [],
});

const Switches = voicePlugin.thingValue(VoiceToolsKind, "switches", switchesValue(VOICE_SWITCHES));

/** One count per session for everyone who follows or raises it. */
const Asked = voicePlugin.local("asked", {
	version: 1,
	params: { session: SessionId },
	members: { wish: Wish, ask: method(obj({ afterAnswer: bool() })) },
});

export default defineFacet((host) => {
	serveToolSwitches(host, VoiceToolsKind, VOICE_SWITCHES, Switches);
	host.serve(Asked, (_params, self) => {
		const wish = self.writable({ asked: 0, afterAnswer: false });
		return {
			wish: self.derive([wish], ([now]) => now),
			ask: async ({ afterAnswer }) => {
				wish.set({ asked: wish.value.asked + 1, afterAnswer });
				return null;
			},
		};
	});
	host.serve(
		HangUp,
		({ session }, principal, _admitted, self) => {
			const shared = self.get(Asked, { session });
			return {
				wish: shared.wish,
				ask: async (args, ctx) => {
					// A page follows; only the session's own agents ask.
					if (principal.kind !== "worker") throw new Error("voice: a session's worker only");
					return shared.ask(args, ctx);
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "person" || (principal.kind === "worker" && principal.session === session)
						? allow({})
						: deny("voice: a person's page, or the session's own agents"),
				),
		},
	);
	serveSelections(host, [Plans]);
	host.serve(
		Calls,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const asProvider = thingAs(self, ModelProvider);
			const token = async (
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<{ readonly token: string } | { readonly refused: Refusal }> => {
				let refused: Refusal = "noPlan";
				for (const { thing, place } of await plans(ctx)) {
					try {
						const held = await asProvider({ workspace: place, thing }, ctx);
						const auth = (await held.authorize?.({}, ctx))?.auth;
						// One set to another address is no ChatGPT plan's.
						if (auth?.apiKey !== undefined && auth.apiKey !== "" && auth.baseUrl === undefined)
							return { token: auth.apiKey };
					} catch (error) {
						if (ctx.abortSignal?.aborted === true) throw error;
						if (error instanceof PluginError && error.code === "pi.providers.sign-in-again")
							refused = "signInAgain";
					}
				}
				return { refused };
			};
			return {
				dial: async ({ offer, before }, ctx) => {
					// As the server, which may use every sign-in: the owner alone gets here.
					const plan = await runtime.value.host.root(token, ctx);
					if ("refused" in plan) return { answer: "", refused: plan.refused };
					const dialled = await dial(plan.token, offer, before);
					if ("answer" in dialled) return { answer: dialled.answer, refused: "" };
					reportError("voice: OpenAI didn't take the call", new Error(dialled.detail), ctx);
					return { answer: "", refused: dialled.refused };
				},
			};
		},
		{ admit: admitOwner },
	);
});

/** Every Codex sign-in in the Pi with its place. */
async function plans(ctx: Ctx<PiRoamPrincipal>) {
	const list = await ctx.get(SelectionList, {
		screen: voicePlugin.id("dial"),
		selection: Plans.name,
		workspace: PI_WORKSPACE,
	});
	// A list has a window only while followed.
	const followed = await list.list.watch(ctx);
	followed.start(async () => {});
	try {
		while (list.list.value.moreAfter) await list.more(ctx);
		return list.list.value.rows.map(({ row, parent }) => ({ thing: row as string as ProviderId, place: parent }));
	} finally {
		await followed.stop();
	}
}
