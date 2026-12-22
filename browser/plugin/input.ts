// A person's mouse and keys from the pane, as the DevTools protocol dispatches them.

import type { PaneMessage } from "./wire.ts";

type Input = Extract<PaneMessage, { readonly type: "mouse" | "key" }>;

const MOUSE = { move: "mouseMoved", down: "mousePressed", up: "mouseReleased", wheel: "mouseWheel" } as const;

export function eventOf(message: Input, at: { readonly x: number; readonly y: number }): object {
	if (message.type === "mouse") {
		const { kind, button, held, clicks, dx, dy, modifiers } = message;
		return {
			type: MOUSE[kind],
			...at,
			modifiers: modifiers ?? 0,
			button: kind === "move" ? (held ? "left" : "none") : (button ?? "left"),
			buttons: held ?? 0,
			...(kind === "wheel" ? { deltaX: dx ?? 0, deltaY: dy ?? 0 } : {}),
			...(kind === "down" || kind === "up" ? { clickCount: clicks ?? 1 } : {}),
		};
	}
	const { down, key, code, vk, modifiers } = message;
	const text = key === "Enter" ? "\r" : [...key].length === 1 ? key : undefined;
	const writes = down && text !== undefined && (modifiers & 7) === 0;
	return {
		type: down ? (writes ? "keyDown" : "rawKeyDown") : "keyUp",
		key,
		code,
		windowsVirtualKeyCode: vk,
		modifiers,
		...(writes ? { text } : {}),
	};
}
