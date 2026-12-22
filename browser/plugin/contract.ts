// What the plugin's facets share: the tools' switches, and what a picked element is in a message.

import { int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { browserPlugin } from "./plugin.ts";

/** The tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const BROWSER_SWITCHES = [
	"open",
	"navigate",
	"snapshot",
	"click",
	"type",
	"press",
	"select",
	"scroll",
	"wait",
	"evaluate",
	"screenshot",
	"console",
	"close",
] as const;

export const BrowserToolsKind = browserPlugin.thing("tools", toolSwitches(BROWSER_SWITCHES, "Browser tools"));

/** What a person picked in a page. Its picture stays on the server, found by `pick`. */
export const PickSubject = obj({
	pick: str({ min: 1, max: 64 }),
	what: oneOf("element", "page"),
	url: str({ max: 2_000 }),
	selector: opt(str({ max: 500 })),
	tag: opt(str({ max: 60 })),
	text: opt(str({ max: 500 })),
	box: opt(obj({ x: int(), y: int(), width: int(), height: int() })),
});

export type PickSubject = Static<typeof PickSubject>;

export const PickMention = defineMentionType(browserPlugin.id("pick"), PickSubject);
