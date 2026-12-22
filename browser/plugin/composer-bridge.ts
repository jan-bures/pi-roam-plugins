// Puts what was picked into the message of the session's composer. The pane has no way to the composer of its own, so a
// part of the composer's row (`BridgePart`, which draws nothing) lends its `insert`. On a phone the composer isn't there
// while the pane shows: the picks wait here for it.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { PickMention, type PickSubject } from "./contract.ts";

type Insert = (pick: PickSubject) => void;

const composers = new Map<SessionId, Insert[]>();
const waiting = new Map<SessionId, PickSubject[]>();

export function addToMessage(session: SessionId, pick: PickSubject): void {
	const insert = composers.get(session)?.[0];
	if (insert !== undefined) insert(pick);
	else waiting.set(session, [...(waiting.get(session) ?? []), pick]);
}

export function BridgePart({ where, insert }: ComposerButtonProps) {
	const { session } = where;
	useEffect(() => {
		if (session === undefined) return;
		const own: Insert = (pick) =>
			insert([{ ...mentionPart(PickMention, pick, labelOf(pick)), id: crypto.randomUUID() }]);
		composers.set(session, [...(composers.get(session) ?? []), own]);
		const picks = waiting.get(session) ?? [];
		waiting.delete(session);
		for (const pick of picks) own(pick);
		return () => {
			const left = (composers.get(session) ?? []).filter((each) => each !== own);
			if (left.length === 0) composers.delete(session);
			else composers.set(session, left);
		};
	}, [session, insert]);
	return null;
}

/** The chip's words: the element's tag and the start of its text, or the page's host. */
export function labelOf({ what, url, tag, text }: PickSubject): string {
	if (what === "page") return `screenshot ${URL.parse(url)?.host || "page"}`.slice(0, 60);
	const start = (text ?? "").slice(0, 40);
	return `<${tag ?? "element"}>${start === "" ? "" : ` ${start}${(text ?? "").length > 40 ? "…" : ""}`}`;
}
