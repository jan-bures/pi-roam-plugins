// The plugin's own objects, shared by its facets.

import {
	arr,
	bool,
	lit,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { browserPlugin } from "./plugin.ts";
import { Tabs, Viewport } from "./wire.ts";

/** A session's browser for a person present in it: the address of its live view, signed in for one use. */
export const BrowserView = browserPlugin.remote("view", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { attach: method(obj({}), obj({ url: str() })) },
});

export const TabName = str({ min: 1, max: 20 });
export const Ref = str({ min: 1, max: 20 });
export const Url = str({ min: 1, max: 4_000 });

/** What an agent's tool asks of the session's browser. A tab left out is the one shown. */
export const Ask = union([
	obj({ do: lit("open"), url: opt(Url), viewport: opt(Viewport) }),
	obj({ do: lit("navigate"), tab: opt(TabName), url: opt(Url), go: opt(oneOf("back", "forward", "reload")) }),
	obj({ do: lit("snapshot"), tab: opt(TabName) }),
	obj({ do: lit("click"), tab: opt(TabName), ref: Ref, double: opt(bool()) }),
	obj({
		do: lit("type"),
		tab: opt(TabName),
		ref: Ref,
		text: str({ max: 100_000 }),
		append: opt(bool()),
		submit: opt(bool()),
	}),
	obj({ do: lit("press"), tab: opt(TabName), key: str({ min: 1, max: 40 }) }),
	obj({ do: lit("select"), tab: opt(TabName), ref: Ref, options: arr(str({ max: 1_000 }), { min: 1, max: 50 }) }),
	obj({
		do: lit("scroll"),
		tab: opt(TabName),
		ref: opt(Ref),
		dx: opt(num({ min: -20_000, max: 20_000 })),
		dy: opt(num({ min: -20_000, max: 20_000 })),
	}),
	obj({
		do: lit("wait"),
		tab: opt(TabName),
		text: opt(str({ min: 1, max: 500 })),
		gone: opt(str({ min: 1, max: 500 })),
		url: opt(str({ min: 1, max: 500 })),
		timeout: opt(num({ min: 0, max: 60 })),
	}),
	obj({ do: lit("evaluate"), tab: opt(TabName), expression: str({ min: 1, max: 100_000 }) }),
	obj({ do: lit("screenshot"), tab: opt(TabName), ref: opt(Ref) }),
	obj({ do: lit("console"), tab: opt(TabName) }),
	obj({ do: lit("close"), tab: opt(TabName), all: opt(bool()) }),
]);

export type Ask = Static<typeof Ask>;

export const ANSWER = {
	/** The tab it was done in, and where that is now; none once it closed. */
	tab: opt(str()),
	url: opt(str()),
	title: opt(str()),
	problem: opt(str()),
	tabs: Tabs,
	/** What the page says: its snapshot, a script's value, its log. */
	page: opt(str()),
	/** Whether `page` was cut. */
	cut: opt(lit(true)),
	/** Whether what was waited for came. */
	met: opt(bool()),
	image: opt(obj({ type: lit("image"), data: str(), mimeType: str() })),
};

export const Answer = obj(ANSWER);

export type Answer = Static<typeof Answer>;

/** A session's browser for its own agents (the session's worker): each call checks Work on this device. */
export const BrowserTools = browserPlugin.remote("agents", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		act: method(Ask, Answer),
		/** The picture of something a person picked, while it is kept. */
		picture: method(obj({ pick: str({ max: 64 }) }), obj({ jpeg: opt(str()) })),
		/** Whether the agents may use the browser. */
		may: method(obj({}), obj({ may: bool() })),
	},
});
