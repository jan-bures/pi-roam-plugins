// The plugin's declarations, imported by every facet.

import { admin, int, lit, method, obj, Server, type Static, union, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { compactionPlugin } from "./plugin.ts";

/** Leaves compaction to Pi: only when the model's context is nearly full. */
export const WHEN_FULL = 0;

export const DEFAULT_AFTER = 400_000;

/** The size of a conversation, in tokens, from which it is summarized. Below 50,000 it would never stop summarizing. */
export const After = union([lit(WHEN_FULL), int({ min: 50_000, max: 2_000_000 })]);
export type After = Static<typeof After>;

/** The one settings thing in Pi. */
export const CompactionSettings = compactionPlugin.thing("settings", {
	version: 1,
	state: { after: After },
	methods: { setAfter: method(obj({ after: After })) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["after"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setAfter"], atLeast: admin },
	},
	seed: { name: "Compaction", input: {} },
});

/** The setting for the sessions' workers. */
export const CompactionLimit = compactionPlugin.remote("limit", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { after: After },
	methods: {},
});
