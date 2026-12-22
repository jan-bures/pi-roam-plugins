// Starting a side chat from a conversation, in one commit: the fork, its rules and its place in the list. The source
// conversation is only read.

import { epochNow, invalid } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, conversationKey, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	AgentDoc,
	AssistantEntry,
	type ConversationId,
	configure,
	defineDoc,
	type EntryId,
	LiveDoc,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import { type SideChat, StartEntry } from "./contract.ts";
import { sideChatPlugin } from "./plugin.ts";

/** A side chat as stored. A deleted one keeps its row, so its tools stay refused. */
type Stored = SideChat & { deleted?: true };

/** The session's side chats, oldest first; it lives in the session's own store, archived and restored with it. */
export const SideChatsDoc = defineDoc<{ chats: Stored[] }>({
	kind: sideChatPlugin.id("chats"),
	version: 1,
	scope: "session",
	initial: () => ({ chats: [] }),
	checkpointWhen: (_value, _ops, { deltasSinceBase }) => deltasSinceBase >= 20,
});

/**
 * The rules, as a message after the shared context instead of a prompt section or a shorter tool list: either of those
 * would change the request's start on some models and lose the prompt cache.
 */
const RULES =
	"This is a side chat: a person opened it beside the conversation above to ask a quick question. The main agent " +
	"goes on with that work in its own conversation and sees nothing of this one, so don't continue, repeat or take " +
	"over the work above, even where a request there looks unanswered. Answer only what is asked below, briefly. You " +
	"can read files and look things up; tools that write, run commands or act in any way are refused here. If " +
	"something should be changed, say what, so the person can ask for it in the main chat.";

/** Forks `from` as it stands into a new side chat named `title`; its key. */
export async function forkSideChat(tx: Tx, from: ConversationKey, title: string): Promise<ConversationKey> {
	const source = conversationId(from);
	if ((await tx.conversation(source)) === undefined)
		throw invalid("args", `side chat: no conversation ${from} in this session`);
	const at = await steadyPoint(tx, source);
	const { model, thinkingLevel } = await tx.doc(AgentDoc, source);
	const chosen =
		model === undefined
			? undefined
			: { model: { provider: model.provider, modelId: model.modelId }, thinkingLevel: thinkingLevel ?? null };
	const { chats } = await tx.doc(SideChatsDoc);
	// Asked beside another side chat: an answer still goes to the chat that one belongs to.
	const target = chats.find(({ conversation }) => conversation === from)?.from ?? from;
	const ownership = { ownership: { kind: "ownerless" } } as const;
	const { id } =
		at === undefined ? await tx.createConversation(ownership) : await tx.forkConversation(source, at, ownership);
	// A fork has the model of its fork point; a pick since then counts too.
	if (chosen !== undefined) await configure(tx, id, chosen);
	const now = epochNow();
	const { content } = inputDraft({ kind: "plugin", plugin: sideChatPlugin.name, name: "Side chat" }, RULES, []);
	await tx.appendEntry(StartEntry, id, {
		data: { at: now },
		model: [{ role: "user", content, timestamp: now }],
	});
	const conversation = conversationKey(id);
	chats.push({ conversation, from: target, title, at: now });
	return conversation;
}

/**
 * The newest entry of `id` a fork may end at: the newest of all, unless the run under way still waits for results of
 * its last tool calls; then the one before those calls. So the fork knows this turn's finished steps too, and never
 * ends on a call without its result. `undefined`: nothing said yet.
 */
async function steadyPoint(tx: Tx, id: ConversationId): Promise<EntryId | undefined> {
	const latest = await tx.latestEntryId(id);
	if (latest === undefined || (await tx.doc(LiveDoc, id)).run === undefined) return latest;
	const answered = new Set<string>();
	let cursor: Parameters<Tx["scanEntries"]>[2];
	do {
		const page = await tx.scanEntries({ conversationId: id, order: "descending" }, 50, cursor);
		for (const entry of page.items) {
			for (const message of entry.model ?? []) if (message.role === "toolResult") answered.add(message.toolCallId);
			if (!AssistantEntry.is(entry)) continue;
			const open = entry.model?.some(
				(message) =>
					message.role === "assistant" &&
					message.content.some((part) => part.type === "toolCall" && !answered.has(part.id)),
			);
			if (open !== true) return latest;
			const before = { conversationId: id, order: "descending", maxEntryId: (entry.id - 1) as EntryId } as const;
			return (await tx.scanEntries(before, 1)).items[0]?.id;
		}
		cursor = page.next;
	} while (cursor !== undefined);
	return latest;
}
