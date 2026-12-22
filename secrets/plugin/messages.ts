// The texts people read.
import { secretsPlugin } from "./plugin.ts";

export const messages = secretsPlugin.messages({
	en: {
		kindTitle: "Secret requests",
		toolsNote: "Agents can ask you for API keys, tokens and passwords in a private card instead of in chat.",
		toolsHidden: "Disabled here: agents here and below can't ask for secrets.",
		toolRequest: "Ask for a secret",
		toolFiles: "Find the files of saved secrets",
		requestTitle: "Secret needed",
		optional: (label: string) => `${label} (optional)`,
		placeholder: "Paste the secret",
		show: (label: string) => `Show ${label}`,
		hide: (label: string) => `Hide ${label}`,
		open: (host: string) => `Get it at ${host}`,
		privacy:
			"Kept out of chat. Saved in a private file on this Pi's machine, which agents' commands can read, and deleted after 24 hours.",
		save: "Save securely",
		decline: "Decline",
		unavailable: "Secrets can't be saved right now. Reload the page and try again.",
		notOpen: "This request is no longer open.",
		mismatch: "These values don't match what was asked for.",
		saveFailed: "The secret could not be saved. Try again.",
	},
});
