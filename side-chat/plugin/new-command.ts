import { type Command, ForumIcon } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { sideChatPlugin } from "./plugin.ts";

/** New side chat, in the command menu; a person may give it a key. */
export const NewSideChat: Command = {
	id: sideChatPlugin.id("new"),
	title: messages.message("newChat"),
	icon: ForumIcon,
};
