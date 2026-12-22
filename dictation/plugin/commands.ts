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

/**
 * The composer's own Send, by its id, to know the person's keys for it. Its contract doesn't export it; were it gone,
 * no key would match and only the button would send.
 */
export const ComposerSend: Command = { id: "pi.transcript.send" as Command["id"], title: messages.message("send") };

export const Discard: Command = {
	id: dictationPlugin.id("discard"),
	title: messages.message("discard"),
	keys: ["escape"],
};
