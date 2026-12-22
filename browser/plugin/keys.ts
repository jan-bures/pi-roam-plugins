// A key by name ("Enter", "Control+a") as the DevTools protocol dispatches it.

type Key = { readonly key: string; readonly code: string; readonly vk: number; readonly text?: string };

const NAMED: Readonly<Record<string, Key>> = {
	Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
	Tab: { key: "Tab", code: "Tab", vk: 9 },
	Escape: { key: "Escape", code: "Escape", vk: 27 },
	Backspace: { key: "Backspace", code: "Backspace", vk: 8 },
	Delete: { key: "Delete", code: "Delete", vk: 46 },
	Space: { key: " ", code: "Space", vk: 32, text: " " },
	Home: { key: "Home", code: "Home", vk: 36 },
	End: { key: "End", code: "End", vk: 35 },
	PageUp: { key: "PageUp", code: "PageUp", vk: 33 },
	PageDown: { key: "PageDown", code: "PageDown", vk: 34 },
	ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
	ArrowUp: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
	ArrowRight: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
	ArrowDown: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
};

const MODIFIERS: Readonly<Record<string, number>> = { Alt: 1, Control: 2, Ctrl: 2, Meta: 4, Shift: 8 };

/** The two key events of `name`, or `undefined` for a key not known. */
export function keyEvents(name: string): readonly [object, object] | undefined {
	// A plus sign alone, or after a modifier ("Control++"), is a key.
	const parts = name.length === 1 ? [name] : name.split(/\+(?=.)/);
	const last = parts.pop()!;
	let modifiers = 0;
	for (const part of parts) {
		if (!Object.hasOwn(MODIFIERS, part)) return undefined;
		modifiers |= MODIFIERS[part]!;
	}
	const key = keyOf(last);
	return key === undefined ? undefined : eventsOf(key, modifiers);
}

function keyOf(name: string): Key | undefined {
	if (Object.hasOwn(NAMED, name)) return NAMED[name];
	const fn = /^F([1-9]|1[0-2])$/.exec(name);
	if (fn !== null) return { key: name, code: name, vk: 111 + Number(fn[1]) };
	if ([...name].length !== 1) return undefined;
	const upper = name.toUpperCase();
	if (/^[A-Z]$/.test(upper)) return { key: name, code: `Key${upper}`, vk: upper.charCodeAt(0), text: name };
	if (/^\d$/.test(name)) return { key: name, code: `Digit${name}`, vk: name.charCodeAt(0), text: name };
	return { key: name, code: "", vk: 0, text: name };
}

function eventsOf(key: Key, modifiers: number): readonly [object, object] {
	const base = { key: key.key, code: key.code, windowsVirtualKeyCode: key.vk, modifiers };
	// With Control, Alt or Meta held a key is a shortcut and writes nothing.
	const text = (modifiers & 7) === 0 ? key.text : undefined;
	return [
		{ ...base, type: text === undefined ? "rawKeyDown" : "keyDown", ...(text === undefined ? {} : { text }) },
		{ ...base, type: "keyUp" },
	];
}
