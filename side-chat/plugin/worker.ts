// The session's side: opening, listing and deleting side chats, and refusing tools that act in them.

import { type Context, defineFacet, invalid, until, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { admitBySessionAccess, defineExtension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { type SideChat, SideChats, TITLE_MAX } from "./contract.ts";
import { forkSideChat, SideChatsDoc } from "./fork.ts";
import { sideChatPlugin } from "./plugin.ts";
import { READING_TOOLS, refusal } from "./reading-tools.ts";

/** In every conversation of the session, as a hook limited to some would need a selection that changes the request. */
const Gate = defineExtension({
	name: sideChatPlugin.id("gate"),
	hooks: [
		hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				if (READING_TOOLS.has(call.name)) return undefined;
				const stored = await api.snapshot(SideChatsDoc, context);
				const here = conversationKey(api.conversationId);
				if (stored?.chats.some(({ conversation }) => conversation === here) !== true) return undefined;
				return { block: refusal(call.name) };
			},
		}),
	],
});

export default defineFacet((host, self) => {
	self.contribute(HarnessPlugins, [Gate]);
	host.serve(
		SideChats,
		({ session }, _principal, _admitted, own) => {
			const harnesses = own.registry(SessionHarness);
			const ready = async (ctx: Context): Promise<OpenHarness> => {
				const open = (await until(harnesses, (value) => value !== undefined, ctx))!;
				await open.ready(ctx);
				return open;
			};
			const stored = own.follow(harnesses, async ({ durable }: OpenHarness, observer, ctx) => {
				const observed = await durable.observeDoc(SideChatsDoc, observer, ctx);
				if (observed !== undefined) return observed;
				// Durable observes only a document that exists.
				await durable.commit(async (tx) => void (await tx.doc(SideChatsDoc)), ctx);
				return (await durable.observeDoc(SideChatsDoc, observer, ctx))!;
			});
			const remove = async (open: OpenHarness, conversation: SideChat["conversation"], ctx: Context) => {
				await open.durable.commit(async (tx) => {
					const chat = (await tx.doc(SideChatsDoc)).chats.find((one) => one.conversation === conversation);
					// Only a side chat: this must never stop the main conversation or a subagent.
					if (chat === undefined) throw invalid("args", `side chat: ${conversation} is no side chat`);
					chat.deleted = true;
				}, ctx);
				await stopConversation(open, conversation, ctx);
			};
			return {
				chats: () =>
					own.derive([stored], ([{ chats }]) =>
						chats
							.filter(({ deleted }) => deleted !== true)
							.map(({ conversation, from, title, at }) => ({ conversation, from, title, at }))
							.reverse(),
					),
				open: async ({ from, parts, requestId }, ctx) => {
					const open = await ready(ctx);
					const title = titleOf(parts);
					const conversation = await open.durable.commit((tx) => forkSideChat(tx, from, title), ctx);
					try {
						// Sent as the caller, through the way every message takes: its author, mentions and templates.
						const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "send");
						if (feed === undefined) throw new Error("side chat: the caller may not send here");
						await feed.submit({ parts, whenBusy: "steer", to: "agent", requestId }, ctx);
					} catch (error) {
						await remove(open, conversation, ctx);
						throw error;
					}
					return { conversation };
				},
				remove: async ({ conversation }, ctx) => {
					await remove(await ready(ctx), conversation, ctx);
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(SideChats) },
	);
});

/** A side chat's name: its question's first line that says something. */
function titleOf(parts: readonly SendPart[]): string {
	const said = parts.map((part) => (typeof part === "string" ? part : `@${part.label}`)).join("");
	const lines = said.split("\n").map((line) => line.replace(/^[\s>]+/, "").trim());
	const line = [...(lines.find((one) => one !== "") ?? "")];
	return line.length > TITLE_MAX / 2 ? `${line.slice(0, TITLE_MAX / 2).join("")}…` : line.join("");
}
