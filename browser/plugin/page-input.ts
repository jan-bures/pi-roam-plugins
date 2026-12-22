// The person's pointer and keys on the live view, as messages to the server.
//
// Keys go through a hidden text field over the view: a phone's keyboard needs one to appear, and an input method writes
// words, not keys. It holds one space, so a phone's Backspace has something to take away and is seen.

import { type RefObject, useEffect } from "react";
import type { PaneMessage } from "./wire.ts";

/** Hovering is told this often at most. */
const MOVE_MS = 40;
/** A finger that moved this far scrolls instead of pressing. */
const DRAG_PX = 8;
const SINK = " ";

type Mouse = Omit<Extract<PaneMessage, { readonly type: "mouse" }>, "type">;

export type PageInput = {
	readonly canvas: RefObject<HTMLCanvasElement | null>;
	readonly sink: RefObject<HTMLTextAreaElement | null>;
	/** Whether the person may act now. */
	readonly on: boolean;
	readonly picking: boolean;
	readonly send: (message: PaneMessage) => void;
	/** Leaves the page for the pane's own controls. */
	readonly leave: () => void;
	readonly cancelPick: () => void;
};

export function usePageInput({ canvas, sink, on, picking, send, leave, cancelPick }: PageInput): void {
	useEffect(() => {
		const view = canvas.current;
		if (view === null || !on) return;
		let movedAt = 0;
		let finger: { id: number; x: number; y: number; startX: number; startY: number; scrolls: boolean } | undefined;
		let wheel: { x: number; y: number; dx: number; dy: number } | undefined;
		const mouse = (event: Mouse) => send({ type: "mouse", ...event });
		const place = ({ clientX, clientY }: MouseEvent) => {
			const box = view.getBoundingClientRect();
			const share = (value: number) => Math.min(1, Math.max(0, value));
			return { x: share((clientX - box.left) / box.width), y: share((clientY - box.top) / box.height) };
		};
		const down = (event: PointerEvent) => {
			event.preventDefault();
			if (picking) return;
			if (event.pointerType === "touch") {
				finger ??= {
					id: event.pointerId,
					x: event.clientX,
					y: event.clientY,
					startX: event.clientX,
					startY: event.clientY,
					scrolls: false,
				};
				view.setPointerCapture(event.pointerId);
				return;
			}
			view.setPointerCapture(event.pointerId);
			sink.current?.focus({ preventScroll: true });
			mouse({ kind: "down", ...place(event), ...buttonOf(event), clicks: clicksOf(event) });
		};
		const move = (event: PointerEvent) => {
			if (finger?.id === event.pointerId) {
				if (Math.hypot(event.clientX - finger.startX, event.clientY - finger.startY) > DRAG_PX)
					finger.scrolls = true;
				if (!finger.scrolls) return;
				turn(event, finger.x - event.clientX, finger.y - event.clientY);
				finger.x = event.clientX;
				finger.y = event.clientY;
				return;
			}
			const now = performance.now();
			if (event.pointerType === "touch" || now - movedAt < MOVE_MS) return;
			movedAt = now;
			if (picking) send({ type: "probe", ...place(event) });
			else mouse({ kind: "move", ...place(event), held: event.buttons & 7, modifiers: modifiersOf(event) });
		};
		const up = (event: PointerEvent) => {
			const at = place(event);
			if (picking) {
				send({ type: "pick", ...at });
				return;
			}
			if (event.pointerType !== "touch") {
				mouse({ kind: "up", ...at, ...buttonOf(event), clicks: clicksOf(event) });
				return;
			}
			if (finger?.id !== event.pointerId) return;
			const { scrolls } = finger;
			finger = undefined;
			if (scrolls) return;
			mouse({ kind: "move", ...at });
			mouse({ kind: "down", ...at, held: 1 });
			mouse({ kind: "up", ...at });
		};
		const lost = () => {
			finger = undefined;
		};
		/** Scrolls by what the person sees, once per frame. */
		const turn = (event: MouseEvent, dx: number, dy: number) => {
			const { width, height } = view.getBoundingClientRect();
			const [w, h] = [Number(view.dataset.width), Number(view.dataset.height)];
			const add = { dx: (dx * w) / width, dy: (dy * h) / height };
			if (wheel !== undefined) {
				wheel.dx += add.dx;
				wheel.dy += add.dy;
				return;
			}
			wheel = { ...place(event), ...add };
			requestAnimationFrame(() => {
				if (wheel !== undefined) mouse({ kind: "wheel", ...wheel, dx: capped(wheel.dx), dy: capped(wheel.dy) });
				wheel = undefined;
			});
		};
		const wheeled = (event: WheelEvent) => {
			if (event.ctrlKey) return;
			event.preventDefault();
			const unit = event.deltaMode === 1 ? 32 : 1;
			turn(event, event.deltaX * unit, event.deltaY * unit);
		};
		const menu = (event: Event) => event.preventDefault();
		view.addEventListener("pointerdown", down);
		view.addEventListener("pointermove", move);
		view.addEventListener("pointerup", up);
		view.addEventListener("pointercancel", lost);
		view.addEventListener("wheel", wheeled, { passive: false });
		view.addEventListener("contextmenu", menu);
		return () => {
			view.removeEventListener("pointerdown", down);
			view.removeEventListener("pointermove", move);
			view.removeEventListener("pointerup", up);
			view.removeEventListener("pointercancel", lost);
			view.removeEventListener("wheel", wheeled);
			view.removeEventListener("contextmenu", menu);
		};
	}, [canvas, sink, on, picking, send]);

	useEffect(() => {
		const field = sink.current;
		if (field === null || !on) return;
		const reset = () => {
			field.value = SINK;
			field.setSelectionRange(1, 1);
		};
		const key = (event: KeyboardEvent, isDown: boolean) => {
			if (event.isComposing || event.keyCode === 229 || event.key === "Unidentified" || event.key === "Process")
				return;
			if (event.key === "F6") {
				if (isDown) leave();
				event.preventDefault();
				return;
			}
			if (picking && event.key === "Escape") {
				if (isDown) cancelPick();
				event.preventDefault();
				event.stopPropagation();
				return;
			}
			if (!isThePages(event)) return;
			event.preventDefault();
			event.stopPropagation();
			const { key, code, keyCode } = event;
			send({ type: "key", down: isDown, key, code, vk: Math.min(255, keyCode), modifiers: modifiersOf(event) });
		};
		const keyDown = (event: KeyboardEvent) => key(event, true);
		const keyUp = (event: KeyboardEvent) => key(event, false);
		const tap = (name: "Backspace" | "Enter", vk: number) => {
			for (const isDown of [true, false])
				send({ type: "key", down: isDown, key: name, code: name, vk, modifiers: 0 });
		};
		const before = (event: InputEvent) => {
			// While words are being put together the field holds them; they go once they are done.
			if (event.isComposing) return;
			if (event.inputType === "deleteContentBackward") tap("Backspace", 8);
			else if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") tap("Enter", 13);
			else if (event.data !== null && event.data !== "") send({ type: "text", text: event.data });
			event.preventDefault();
		};
		const composed = ({ data }: CompositionEvent) => {
			if (data !== "") send({ type: "text", text: data });
			reset();
		};
		const paste = (event: ClipboardEvent) => {
			event.preventDefault();
			const text = event.clipboardData?.getData("text/plain").slice(0, 100_000) ?? "";
			if (text !== "") send({ type: "text", text });
		};
		reset();
		field.addEventListener("keydown", keyDown);
		field.addEventListener("keyup", keyUp);
		field.addEventListener("beforeinput", before);
		field.addEventListener("compositionend", composed);
		field.addEventListener("paste", paste);
		return () => {
			field.removeEventListener("keydown", keyDown);
			field.removeEventListener("keyup", keyUp);
			field.removeEventListener("beforeinput", before);
			field.removeEventListener("compositionend", composed);
			field.removeEventListener("paste", paste);
		};
	}, [sink, on, picking, send, leave, cancelPick]);
}

/** Whether the page gets a key: not the person's own browser's shortcuts, nor Pi's (Ctrl+K), nor a paste. */
function isThePages(event: KeyboardEvent): boolean {
	if (event.altKey && !event.ctrlKey) return false;
	if (event.ctrlKey || event.metaKey)
		return /^(a|z|y|Backspace|Delete|Home|End|Enter|Arrow(Left|Right|Up|Down))$/i.test(event.key) && !event.altKey;
	return !/^F\d+$/.test(event.key);
}

/** The protocol's modifier bits; Cmd is the page's Ctrl, as the browser runs on Linux. */
function modifiersOf(event: MouseEvent | KeyboardEvent): number {
	return (event.altKey ? 1 : 0) | (event.ctrlKey || event.metaKey ? 2 : 0) | (event.shiftKey ? 8 : 0);
}

function buttonOf(event: PointerEvent): Pick<Mouse, "button" | "held" | "modifiers"> {
	const button = event.button === 2 ? "right" : event.button === 1 ? "middle" : "left";
	return { button, held: event.buttons & 7, modifiers: modifiersOf(event) };
}

let last = { at: 0, x: 0, y: 0, count: 1 };

/** Which press in a row this is: pointer events don't count them. */
function clicksOf({ type, timeStamp, clientX, clientY }: PointerEvent): number {
	if (type === "pointerdown") {
		const near = timeStamp - last.at < 500 && Math.hypot(clientX - last.x, clientY - last.y) < 6;
		last = { at: timeStamp, x: clientX, y: clientY, count: near ? (last.count % 3) + 1 : 1 };
	}
	return last.count;
}

function capped(value: number): number {
	return Math.min(5_000, Math.max(-5_000, value));
}
