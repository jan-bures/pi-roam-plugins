// The live view's socket, between a pane and the server. Binary frames are pictures of the shown page (JPEG), each
// answered with `drawn`: the next comes only then. Text frames are the JSON messages below. What a person does goes the
// same way, so a click arrives in order; the server takes it only from a person with Use on this device.

import {
	arr,
	bool,
	int,
	lit,
	num,
	obj,
	oneOf,
	opt,
	type SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import type { PickSubject } from "./contract.ts";
import { browserPlugin } from "./plugin.ts";

export const Viewport = oneOf("desktop", "tablet", "phone");
export type Viewport = Static<typeof Viewport>;

export type BrowserState = {
	/** Whether the session has a browser now. */
	readonly live: boolean;
	readonly tabs: readonly { readonly id: string; readonly url: string; readonly title: string }[];
	readonly active: string | null;
	readonly loading: boolean;
	readonly problem: "blocked" | "failed" | "crashed" | "ended" | null;
	readonly viewport: Viewport;
	readonly width: number;
	readonly height: number;
	/** Who acts: anyone; a person just did, so agents wait; a person took control. */
	readonly control: "free" | "acting" | "taken";
};

export type ServerMessage =
	| { readonly type: "state"; readonly state: BrowserState; readonly acts: boolean }
	/** The drop-down that was pressed: the page's picture can't show its list. */
	| {
			readonly type: "options";
			readonly options: readonly { readonly label: string; readonly chosen: boolean; readonly off: boolean }[];
	  }
	/** The box of what the picker points at, in the page's pixels. */
	| {
			readonly type: "probed";
			readonly box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
	  }
	| { readonly type: "picked"; readonly pick: PickSubject }
	| { readonly type: "refused"; readonly why: string }
	| { readonly type: "ping" };

/** A place in the page as a share of its width or height: the pane shows the page at any size. */
const Share = num({ min: 0, max: 1 });
const Tab = str({ min: 1, max: 20 });

/** What only looks. */
const Looking = [obj({ type: lit("visible"), on: bool() }), obj({ type: lit("drawn") })] as const;

export const PaneMessage = union([
	...Looking,
	obj({ type: lit("open"), url: opt(str({ max: 4_000 })) }),
	obj({ type: lit("go"), url: str({ max: 4_000 }) }),
	obj({ type: lit("move"), to: oneOf("back", "forward", "reload", "stop") }),
	obj({ type: lit("show"), tab: Tab }),
	obj({ type: lit("close"), tab: Tab }),
	obj({ type: lit("viewport"), viewport: Viewport }),
	obj({ type: lit("control"), take: bool() }),
	obj({
		type: lit("mouse"),
		kind: oneOf("move", "down", "up", "wheel"),
		x: Share,
		y: Share,
		button: opt(oneOf("left", "middle", "right")),
		held: opt(int({ min: 0, max: 7 })),
		clicks: opt(int({ min: 1, max: 3 })),
		dx: opt(num({ min: -5_000, max: 5_000 })),
		dy: opt(num({ min: -5_000, max: 5_000 })),
		modifiers: opt(int({ min: 0, max: 15 })),
	}),
	obj({
		type: lit("key"),
		down: bool(),
		key: str({ min: 1, max: 40 }),
		code: str({ max: 40 }),
		vk: int({ min: 0, max: 255 }),
		modifiers: int({ min: 0, max: 15 }),
	}),
	obj({ type: lit("text"), text: str({ min: 1, max: 100_000 }) }),
	obj({ type: lit("choose"), index: int({ min: 0, max: 300 }) }),
	obj({ type: lit("probe"), x: Share, y: Share }),
	obj({ type: lit("pick"), x: Share, y: Share }),
	obj({ type: lit("shot") }),
]);

export type PaneMessage = Static<typeof PaneMessage>;

/** No access to this device is left: the pane stops. */
export const CLOSE_FORBIDDEN = 4403;
/** The person's access changed: the pane connects again, and it is read anew. */
export const CLOSE_ACCESS = 4409;
/** The plugin or the server restarts. */
export const CLOSE_RESTART = 1012;
export const PING_MS = 15_000;

export const VIEW_PATH = browserPlugin.route("view");

export function viewPath(session: SessionId): string {
	return `${VIEW_PATH}/${encodeURIComponent(session)}`;
}

export const Tabs = arr(obj({ tab: str(), url: str(), title: str(), shown: bool() }));
