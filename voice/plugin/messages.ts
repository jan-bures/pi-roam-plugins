// The texts people read.
import { voicePlugin } from "./plugin.ts";

export const messages = voicePlugin.messages({
	en: {
		call: "Call",
		callTip: "Talk with this agent",
		hangUp: "Hang up",
		onAnother: "You are on a call in another chat",
		mute: "Mute",
		unmute: "Unmute",
		calling: "Calling…",
		listening: "Listening",
		muted: "Muted",
		working: "Working…",
		inChat: (name: string) => `Call in ${name}`,
		you: "You",
		toolsTitle: "Voice calls",
		toolsNote: "An agent on a call can end it when you ask it to.",
		toolsHidden: "Disabled here: agents here and below can't end calls.",
		toolHangUp: "End the call",
		close: "Close",

		insecure: "Browsers allow the microphone only over HTTPS or on localhost. Open this Pi at its https:// address.",
		unsupported: "This browser can't make calls.",
		denied:
			"The microphone is blocked for this site. Allow it in the browser's site settings (the icon beside the address), then try again.",
		noMicrophone: "No microphone was found.",
		inUse: "The microphone couldn't be opened. Another app may be using it.",
		noPlan: "Calls need a ChatGPT plan: sign in to OpenAI Codex in Pi's Settings, under Models.",
		signInAgain: "Pi's OpenAI Codex sign-in has expired. Sign in again in Pi's Settings.",
		refused: "OpenAI refused the call. Its voice service may have changed, or your plan may not include it.",
		planLimit: "Your ChatGPT plan's voice limit is reached. Try again later.",
		unreachable: "The call couldn't be connected. Check the connection and try again.",
		lost: "The call was cut off. The agent goes on with what you asked.",
		idle: "The call ended after 5 quiet minutes.",
		ended: "OpenAI ended the call. Call again to go on.",
	},
});
