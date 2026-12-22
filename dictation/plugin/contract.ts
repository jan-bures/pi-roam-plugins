// The plugin's declarations, imported by every facet. A recording is no member's argument: it goes to the transcribe
// route (`server.ts`), at an address signed for the person speaking.

import {
	admin,
	int,
	lit,
	method,
	obj,
	oneOf,
	Server,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { dictationPlugin } from "./plugin.ts";

/** Why a recording was not transcribed: `messages` has a sentence for each. */
export const Refusal = oneOf("noModel", "memory", "busy", "tooLong", "failed");
export type Refusal = Static<typeof Refusal>;

/** The speech model on this machine: the folder in use and how it was found. */
export const Model = union([
	obj({ kind: lit("found"), folder: str(), from: oneOf("chosen", "downloaded", "droid") }),
	obj({ kind: lit("missing") }),
]);
export type Model = Static<typeof Model>;

/** The model's download. */
export const Download = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("running"), received: int({ min: 0 }) }),
	obj({ kind: lit("unpacking") }),
	obj({ kind: lit("failed"), why: oneOf("network", "checksum", "space", "unpack") }),
]);
export type Download = Static<typeof Download>;

/** A folder on Pi's machine, or `""`: look in the usual places. */
export const ModelFolder = str({ max: 4096, pattern: "^(/.*)?$" });

/** The page's way to dictate, for any signed-in person. */
export const Dictation = dictationPlugin.remote("dictation", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Loads the speech model while the person speaks; says at once when nothing could be transcribed. */
		prepare: method(obj({}), obj({ refused: union([Refusal, lit("")]) })),
		/** Where to send one recording: signed in as the caller, for one use within a minute. */
		address: method(obj({}), obj({ url: str() })),
	},
});

/** The one settings thing in Pi. */
export const DictationSettings = dictationPlugin.thing("settings", {
	version: 1,
	state: { folder: str(), model: Model, download: Download },
	methods: {
		setFolder: method(obj({ folder: ModelFolder })),
		startDownload: method(obj({})),
		cancelDownload: method(obj({})),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["folder", "model", "download"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setFolder", "startDownload", "cancelDownload"],
			atLeast: admin,
		},
	},
	seed: { name: "Dictation", input: {} },
});
