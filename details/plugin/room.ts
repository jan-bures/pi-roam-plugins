// Whether the card fits beside the chat's text, and where: at the top right of the chat's pane, clear of the text column
// and the composer, which move toward the start where the end margin alone is too narrow (`shift`, `chat-shift.tsx`).
// Decided from the pane's width and the column's natural one, never from where the column stands now, so moving it
// changes no answer. The column's width is measured from Pi's own `TranscriptColumn` and the card's from its stylesheet
// (both in a hidden probe), so a larger text size counts. The pane's box is read from the layout plugin's marks
// (`data-pane-body`): no contract gives it. Were they renamed, nothing fits and the button opens a popover instead.

import { type RefObject, useLayoutEffect, useState } from "react";
import { movable, watchMovable } from "./chat-shift.tsx";

const CHAT = '[data-pane-body][data-pane="transcript"]';

/** Between the card and the pane's edge: past a classic scrollbar. */
const EDGE = 24;
/** Between the card and the text column, which the composer's field overhangs by 16px. */
const CLEAR = 32;

/** What a moved column keeps at its start: its own padding in a wide view. */
const START = 32;

/** Where the card goes, from its anchor's own place, and how far the chat in `pane` moves toward the start for it. */
export type Room = {
	readonly top: number;
	readonly left: number;
	readonly maxHeight: number;
	readonly pane: HTMLElement;
	readonly shift: number;
};

/**
 * The room for a card as wide as `card` beside a text column as wide as `column`, both in the hidden probe; `anchor` is
 * an element of the session's frame. `undefined`: none, or not looked for (`active` false).
 */
export function useRoom(
	anchor: RefObject<HTMLElement | null>,
	column: RefObject<HTMLElement | null>,
	card: RefObject<HTMLElement | null>,
	active: boolean,
): Room | undefined {
	const [room, setRoom] = useState<Room>();
	useLayoutEffect(() => {
		const from = anchor.current;
		const frame = from?.parentElement;
		if (!active || !from || !frame || !column.current || !card.current) {
			setRoom(undefined);
			return;
		}
		const text = column.current;
		const wanted = card.current;
		let pane: HTMLElement | null = null;
		const place = () => {
			const found = frame.querySelector<HTMLElement>(CHAT);
			if (found !== pane) {
				if (pane !== null) sizes.unobserve(pane);
				if (found !== null) sizes.observe(found);
				pane = found;
				watch();
			}
			const next = pane === null ? undefined : roomIn(pane, from, text.offsetWidth, wanted.offsetWidth);
			setRoom((now) => (same(now, next) ? now : next));
		};
		const sizes = new ResizeObserver(place);
		const marks = new MutationObserver(place);
		// Another tab in the chat's place renames the pane's mark. Added elements matter only while the chat isn't found:
		// a streaming answer would otherwise wake this at every word.
		const watch = () => {
			marks.disconnect();
			marks.observe(frame, { subtree: true, attributeFilter: ["data-pane"], childList: pane === null });
		};
		watch();
		const unwatch = watchMovable(place);
		for (const each of [frame, text, wanted]) sizes.observe(each);
		place();
		return () => {
			unwatch();
			sizes.disconnect();
			marks.disconnect();
		};
	}, [anchor, column, card, active]);
	return room;
}

function roomIn(pane: HTMLElement, from: HTMLElement, text: number, card: number): Room | undefined {
	const box = pane.getBoundingClientRect();
	const beside = card + EDGE + CLEAR;
	const start = movable(pane) ? START : beside;
	if (text === 0 || box.width < start + text + beside) return undefined;
	const origin = from.getBoundingClientRect();
	return {
		top: Math.round(box.top - origin.top + EDGE / 2),
		left: Math.round(box.right - origin.left - EDGE - card),
		maxHeight: Math.round(box.height - EDGE),
		pane,
		shift: Math.max(0, Math.ceil(beside - (box.width - text) / 2)),
	};
}

function same(a: Room | undefined, b: Room | undefined): boolean {
	return (
		a?.top === b?.top &&
		a?.left === b?.left &&
		a?.maxHeight === b?.maxHeight &&
		a?.pane === b?.pane &&
		a?.shift === b?.shift
	);
}
