// Moving the main chat aside for the card. A conversation's view stands whole in Pi's drop zone (`AttachDrop`): its
// transcript, the scroll-to-end button, the subagents' bar and the composer, each centred in the view's width. So this
// draws that token's component as it is and lets what it holds reach past the view's start edge, unseen (clipped), by
// twice the distance: everything centred moves by the distance together, the column keeps its width, so no line wraps
// anew and the reader stays where they were, and the scrollbar stays at the pane's end edge.
//
// Which view moves is the host's to say (`moveChat`): the one inside the chat's pane. Subagents' and side chats' views
// stand in panes of their own and never do.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentEntry } from "@earendil-works/pi-roam/v1/web/kit";
import {
	AttachDrop,
	type AttachDropProps,
	Transcript,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, type ReactNode, useCallback, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import styles from "./details.module.css";
import { detailsPlugin } from "./plugin.ts";

/** By session area (`SessionSide.area`): the chat's pane and how far its content moves toward the start, in pixels. */
const moves = new Map<string, { readonly pane: HTMLElement; readonly by: number }>();
const listeners = new Set<() => void>();

/** The views drawn so, and who asks whether a pane holds one. */
const views = new Set<HTMLElement>();
const watchers = new Set<() => void>();

/** Whether what `pane` shows can move: another plugin's own drop zone may stand in this one's place. */
export function movable(pane: HTMLElement): boolean {
	return [...views].some((view) => pane.contains(view));
}

/** Calls `changed` as a view that can move comes or goes, until the answer is called. */
export function watchMovable(changed: () => void): () => void {
	watchers.add(changed);
	return () => watchers.delete(changed);
}

/** Moves what `pane` of `area` shows by `by` pixels until the answer is called. */
export function moveChat(area: string, pane: HTMLElement, by: number): () => void {
	const move = { pane, by };
	const tell = () => {
		for (const changed of listeners) changed();
	};
	moves.set(area, move);
	tell();
	return () => {
		if (moves.get(area) !== move) return;
		moves.delete(area);
		tell();
	};
}

function subscribe(changed: () => void): () => void {
	listeners.add(changed);
	return () => listeners.delete(changed);
}

function Moved({ area, children }: { readonly area: string; readonly children: ReactNode }) {
	const view = useRef<HTMLDivElement>(null);
	const by = useSyncExternalStore(
		subscribe,
		useCallback(() => {
			const move = moves.get(area);
			return move?.pane.contains(view.current) ? move.by : 0;
		}, [area]),
	);
	useLayoutEffect(() => {
		const element = view.current!;
		const tell = () => {
			for (const changed of watchers) changed();
		};
		views.add(element);
		tell();
		return () => {
			views.delete(element);
			tell();
		};
	}, []);
	// Both elements always, so moving never draws the conversation anew.
	return (
		<div className={styles.chatView} ref={view}>
			<div className={styles.chatMoved} style={{ marginInlineStart: by === 0 ? undefined : -2 * by }}>
				{children}
			</div>
		</div>
	);
}

/**
 * Replaces `AttachDrop` with the component there was, its children in `Moved`. The token hands a replacement no
 * built-in, so it is taken from the registry; when the transcript plugin's code changes under an open page this steps
 * aside once, to find the new one.
 */
export function wrapChatView(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, detailsPlugin.id("chat-view"), (self) => {
		const components = self.registry(Components);
		const entries = self.writable<readonly ComponentEntry[]>([]);
		self.contribute(Components, entries);
		let inner: unknown;
		let own: unknown;
		let transcript: unknown;
		self.on(components, ({ value }) => {
			const zone = value?.get(AttachDrop.name)?.value.component;
			const drawn = value?.get(Transcript.name)?.value.component;
			if (zone === undefined) return;
			if (transcript !== undefined && drawn !== transcript) {
				transcript = drawn;
				inner = undefined;
				own = undefined;
				entries.set([]);
				return;
			}
			transcript = drawn;
			if (zone === own || zone === inner) return;
			inner = zone;
			// The registry keeps components without their props' type; this one is the `AttachDrop` token's.
			const wrap = withMove(zone as unknown as ComponentType<AttachDropProps>);
			own = wrap;
			entries.set([componentOf(AttachDrop, wrap, { replaces: true })]);
		});
	});
}

function withMove(Zone: ComponentType<AttachDropProps>): ComponentType<AttachDropProps> {
	return function MovableChatView({ children, ...props }: AttachDropProps) {
		const area = useSessionSide()?.area;
		// The start screen's composer stands in a zone too, in no session's area: left alone.
		return <Zone {...props}>{area === undefined ? children : <Moved area={area}>{children}</Moved>}</Zone>;
	};
}
