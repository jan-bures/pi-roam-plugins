// `/btw question` and `/aside question` in a message about to be sent.

import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";

export const SIDE_COMMANDS = ["btw", "aside"] as const;

// Generous on purpose (a leading space, a phone's capital letter, a comma): what looks like the command must not reach
// the main agent. `/btw-notes` stays a prompt template's own name.
const COMMAND = new RegExp(`^\\s*/(?:${SIDE_COMMANDS.join("|")})(?![\\w-])[\\s,:]*`, "i");

/** What the command in `parts` asks, its mentions kept; empty for the command alone; `undefined`: no command. */
export function sideAsked(parts: readonly SendPart[]): readonly SendPart[] | undefined {
	const [first, ...rest] = parts;
	if (typeof first !== "string" || !COMMAND.test(first)) return undefined;
	const asked = first.replace(COMMAND, "");
	const all = asked === "" ? rest : [asked, ...rest];
	return all.every((part) => typeof part === "string" && part.trim() === "") ? [] : all;
}
