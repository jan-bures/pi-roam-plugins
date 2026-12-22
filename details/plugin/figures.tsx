// The context's use and the cost, as Pi's composer shows them. The composer's footer hands its replacement the finished
// figures (`ComposerFooterView`), so this passes the footer on untouched and lends the same element to the details:
// one measure, Pi's own, nothing read twice. A conversation without a composer on the page has no figures.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { isValidElement, type ReactNode, useCallback, useLayoutEffect, useSyncExternalStore } from "react";

const shown = new Map<string, ReactNode>();
const listeners = new Set<() => void>();

const keyOf = (session: SessionId, conversation: ConversationKey) => `${session}\n${conversation}`;

/** The composer's footer as Pi draws it, its figures lent to the details while it shows. */
export function LendingFooter(props: ComposerFooterViewProps) {
	const { BuiltIn, figures, location } = props;
	const key = conversationOf(location);
	useLayoutEffect(() => {
		if (key === undefined) return;
		shown.set(key, figures);
		for (const changed of listeners) changed();
		return () => {
			if (shown.get(key) !== figures) return;
			shown.delete(key);
			for (const changed of listeners) changed();
		};
	}, [key, figures]);
	return <BuiltIn {...props} />;
}

/** The figures of `session`'s `conversation`; none while no composer of it shows. */
export function useFigures(session: SessionId, conversation: ConversationKey): ReactNode {
	const key = keyOf(session, conversation);
	return useSyncExternalStore(
		useCallback((changed: () => void) => {
			listeners.add(changed);
			return () => listeners.delete(changed);
		}, []),
		() => shown.get(key),
	);
}

/**
 * Which conversation a footer is of. The footer isn't told, but its `location` is documented as the sessions plugin's
 * `SessionLocation`, whose props name it; any other element there lends no figures.
 */
function conversationOf(location: ReactNode): string | undefined {
	if (!isValidElement<{ readonly session?: unknown; readonly conversation?: unknown }>(location)) return undefined;
	const { session, conversation } = location.props;
	if (typeof session !== "string" || typeof conversation !== "string") return undefined;
	return keyOf(session as SessionId, conversation as ConversationKey);
}
