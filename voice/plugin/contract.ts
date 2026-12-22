// The plugin's one server object, imported by every facet.

import { arr, bool, int, method, obj, oneOf, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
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

export const Wish = obj({ asked: int({ min: 0 }), afterAnswer: bool() });

/** Session `session`'s wish to end its call: its agents ask, the page on the call follows. */
export const HangUp = voicePlugin.remote("hang-up", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	/** How often it was asked since the server started, and whether the last time after the agent's answer. */
	state: { wish: Wish },
	methods: { ask: method(obj({ afterAnswer: bool() })) },
});

export const VOICE_SWITCHES = ["hang_up"] as const;

/** The agents' tool, with its switch in Settings. */
export const VoiceToolsKind = voicePlugin.thing("tools", toolSwitches(VOICE_SWITCHES, "Voice calls"));
