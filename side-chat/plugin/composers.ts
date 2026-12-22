// The composers on the page by a key, to quote into one from another pane. A quote for a composer that isn't there (on a
// phone one view shows at a time) waits until it comes.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ComposerHandle, Quote } from "@earendil-works/pi-roam/v1/web/transcript";

const shown = new Map<string, ComposerHandle>();
const waiting = new Map<string, Quote[]>();

/** The key of a conversation's own composer: its draft's, as the transcript plugin documents it (`ComposerProps`). */
export function chatComposer(session: SessionId, conversation: ConversationKey): string {
	return `${session}/${conversation}`;
}

/** The key of the start page's composer in the session area `area`. */
export function startComposer(area: string): string {
	return `start:${area}`;
}

export function composerShown(key: string, handle: ComposerHandle): () => void {
	shown.set(key, handle);
	for (const quote of waiting.get(key) ?? []) handle.quote(quote);
	waiting.delete(key);
	return () => {
		if (shown.get(key) === handle) shown.delete(key);
	};
}

export function quoteInto(key: string, quote: Quote): void {
	const handle = shown.get(key);
	if (handle !== undefined) handle.quote(quote);
	else waiting.set(key, [...(waiting.get(key) ?? []), quote]);
}
