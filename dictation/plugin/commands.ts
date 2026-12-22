// The keys, which a person can change in Pi's keyboard shortcuts.
import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { MicIcon } from "./mic-icon.tsx";
import { dictationPlugin } from "./plugin.ts";

/** Starts a dictation, and ends it with its text in the draft. */
export const Dictate: Command = {
	id: dictationPlugin.id("dictate"),
	title: messages.message("dictate"),
	icon: MicIcon,
	keys: ["mod+shift+d"],
};

export const Discard: Command = {
	id: dictationPlugin.id("discard"),
	title: messages.message("discard"),
	keys: ["escape"],
};
