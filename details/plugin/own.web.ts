// What the page's parts share: the command, the side view's token and the card's remembered state.
import { bool } from "@earendil-works/pi-roam/v1";
import { type Command, plugin, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { detailsPlugin } from "./plugin.ts";

const detailsWeb = plugin("local.details");

/** The icon of the button, the command and the side view. */
export const DetailsIcon = ViewAgendaIcon;

/** Shows or hides the details, in whichever form there is room for. Ctrl+I is no command of Pi's and no browser's own. */
export const ToggleDetails: Command = {
	id: detailsPlugin.id("toggle"),
	title: messages.message("toggle"),
	icon: DetailsIcon,
	keys: ["mod+i"],
};

/** The details as a view of the session's area, from its "+" menu. */
export const DetailsPane = detailsWeb.sidePart<undefined>("panel");

/** Whether the card beside the chat is open: the person's own on this device, for every session. */
export const CardOpen = detailsWeb.pageSlot<boolean>("card-open", {
	initial: true,
	stored: { version: 1, schema: bool() },
});
