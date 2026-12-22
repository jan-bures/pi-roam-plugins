// Words on their way between the call and the chat.

import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import type { Said } from "./contract.ts";

/** Something the agent wrote that the voice should know. */
export type News = {
	readonly kind: "progress" | "answer" | "failed" | "stopped";
	readonly text: string;
};

const INPUT = "pi.harness.input";
const ASSISTANT = "pi.assistant";

/** The newest entry's id; 0 for an empty chat. */
export function newestOf(view: ConversationView): number {
	return view.entries.at(-1)?.id ?? 0;
}

/** Whether the agent works. */
export function worksIn(view: ConversationView): boolean {
	return (view.docs["pi.live"] as { readonly run?: unknown } | undefined)?.run !== undefined;
}

/** What the agent wrote after entry `after`, oldest first. */
export function newsAfter(view: ConversationView, after: number): News[] {
	return view.entries.flatMap((entry): News[] => {
		if (entry.id <= after || entry.kind !== ASSISTANT) return [];
		const message = entry.model?.find(({ role }) => role === "assistant") as
			| { readonly stopReason?: string; readonly content: readonly { readonly type: string }[] }
			| undefined;
		if (message === undefined) return [];
		const text = textOf(entry);
		if (message.stopReason === "aborted") return [{ kind: "stopped", text }];
		if (message.stopReason === "error") return [{ kind: "failed", text }];
		if (text === "") return [];
		return [{ kind: message.content.some(({ type }) => type === "toolCall") ? "progress" : "answer", text }];
	});
}

/** The chat's last words before the call, for the voice to know what it is about. */
export function saidBefore(view: ConversationView): Said[] {
	const said: Said[] = [];
	for (const entry of view.entries) {
		if (entry.kind !== INPUT && entry.kind !== ASSISTANT) continue;
		const text = cut(forSpeech(textOf(entry)), 1200);
		if (text !== "") said.push({ role: entry.kind === INPUT ? "user" : "assistant", text });
	}
	return said.slice(-8);
}

/** An entry's words, without the blocks an input starts with for the agent (who sent it, what people said). */
function textOf(entry: EntryRecord): string {
	return (entry.model ?? [])
		.flatMap(({ content }): string[] =>
			typeof content === "string"
				? [content]
				: content.flatMap((part) =>
						part.type === "text" && !/^<(sender|chat)\b/.test(part.text) ? [part.text] : [],
					),
		)
		.join("\n")
		.trim();
}

/** Markdown as it can be said: code and tables only named, marks and addresses off. */
export function forSpeech(markdown: string): string {
	return markdown
		.replace(/^\s*(```|~~~)[\s\S]*?(?:^\s*\1.*$|(?![\s\S]))/gm, "(code, shown in the chat)")
		.replace(/(?:^\s*\|.*\|\s*$\n?)+/gm, "(a table, shown in the chat)\n")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/^\s*(?:#{1,6}|>)\s+/gm, "")
		.replace(/\*\*|__|`/g, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** At most `max` characters, saying that there is more. */
export function cut(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max - 32).trimEnd()}… (the rest is in the chat)`;
}

/** The voice service takes at most 500 bytes of text at a time: `text` in such pieces, no character split. */
export function pieces(text: string, max = 500): string[] {
	const encoder = new TextEncoder();
	const all: string[] = [];
	let piece = "";
	let size = 0;
	for (const word of text.split(/(?<=\s)/)) {
		for (const part of encoder.encode(word).length <= max ? [word] : [...word]) {
			const bytes = encoder.encode(part).length;
			if (size + bytes > max) {
				all.push(piece);
				piece = "";
				size = 0;
			}
			piece += part;
			size += bytes;
		}
	}
	if (piece !== "") all.push(piece);
	return all;
}

/**
 * Whether `text` ends the call: `"only"` when it says nothing else, `"also"` when it may hold a request too ("Commit
 * that. Bye."), so the agent still gets it.
 */
export function farewell(text: string): "only" | "also" | undefined {
	const words = text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
	const asks =
		/^(?:(?:ok|okay|great|thanks|thank you|alright|all right|and|so|now|please|can|could|you|just) )*(?:hang up|end (?:the|this) call)(?: (?:now|please|then|the call|the phone|for me|thanks|thank you|bye|goodbye))*$/;
	if (asks.test(words)) return "only";
	if (!/\b(?:bye|goodbye|good bye|hang up|end the call|end this call)$/.test(words)) return undefined;
	// "How do I say goodbye" is no goodbye.
	if (
		/\b(?:say|said|says|saying|don t|do not|not|to|when|if) (?:bye|goodbye|good bye|hang up|end the call|end this call)$/.test(
			words,
		)
	)
		return undefined;
	return /^(?:(?:ok|okay|great|thanks|thank you|alright|all right|that s all|for now|bye|goodbye|good bye|pi|then) ?)+$/.test(
		words,
	)
		? "only"
		: "also";
}

/** A turn of the call. */
export type Turn = { readonly role: "user" | "assistant"; readonly text: string };

/**
 * A spoken request as the agent gets it: the words, what was said in the call since the last one (a "yes" means
 * nothing without it), and in a call's first one how to take them.
 */
export function asMessage(request: string, since: readonly Turn[], first: boolean): string {
	const lines = [request];
	if (since.length > 0)
		lines.push(
			"",
			"Said on the call before that:",
			...since.map(({ role, text }) => `> ${role === "user" ? "Me" : "Voice"}: ${text.replaceAll("\n", " ")}`),
		);
	if (first)
		lines.push(
			"",
			"(By voice, so words may be misheard. I hear your answers: keep them short, and ask before anything hard to undo.)",
		);
	return lines.join("\n");
}
