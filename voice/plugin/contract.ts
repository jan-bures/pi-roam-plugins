// The plugin's one server object, imported by every facet.

import { arr, method, obj, oneOf, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "./plugin.ts";

/** Why a call was not connected: `messages` has a sentence for each. */
export const Refusal = oneOf("noPlan", "signInAgain", "refused", "planLimit", "unreachable");
export type Refusal = Static<typeof Refusal>;

/** Something said in the chat before the call. */
export const Said = obj({ role: oneOf("user", "assistant"), text: str({ min: 1, max: 1500 }) });
export type Said = Static<typeof Said>;

/** Connects calls. For the Pi's owner alone, whose plan they use. */
export const Calls = voicePlugin.remote("calls", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Takes the browser's WebRTC offer to OpenAI and answers with theirs; the sound then goes straight between them. */
		dial: method(
			obj({ offer: str({ min: 1, max: 64_000 }), before: arr(Said, { max: 12 }) }),
			obj({ answer: str(), refused: str({ max: 40 }) }),
		),
	},
});
