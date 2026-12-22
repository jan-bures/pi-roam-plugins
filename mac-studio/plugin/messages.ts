import { macStudioPlugin } from "./plugin.ts";

export const messages = macStudioPlugin.messages({
	en: {
		kindTitle: "Mac Studio",
		gateway: "Gateway",
		statusConnected: "Connected · Mac Studio gateway",
		gatewayFrom: "Set in ~/.pi/agent/models.json (mac)",
		statusNeedsAddress: "Gateway address missing in ~/.pi/agent/models.json",
		statusNeedsKey: "API key missing in ~/.pi/agent/auth.json",
		signInHint: "The Mac Studio API key is read from ~/.pi/agent/auth.json on the server.",
		refreshFailed: "Could not refresh models from Mac Studio",
	},
});
