// What a side chat may call: a list of tools known to only read, everything else refused. A tool nobody listed (a new
// one, another plugin's, any MCP server's, which don't say whether they act) counts as acting.

import { CODEMODE_TOOL_NAME } from "@earendil-works/pi-roam/v1/worker";

const BY_NAMESPACE: Readonly<Record<string, readonly string[]>> = {
	pi__agent_to_agent__messages: ["list", "answer"],
	pi__canvas__board: ["read", "view"],
	pi__context__tools: ["search", "read"],
	pi__docs__tools: ["list", "read"],
	pi__html_widgets__widget: ["read", "state", "errors"],
	pi__markdown_documents__document: ["read"],
	pi__model_tools__tools: ["models"],
	pi__ports__forwards: ["list"],
	pi__prompt__instructions: ["read"],
	pi__sessions__session: ["config"],
	pi__subagents__tools: ["list", "answer"],
	pi__terminals__tools: ["list", "read", "capture"],
	pi__things__workspace: ["things", "workspaces", "archived"],
	pi__vcs__tools: ["comments"],
};

/**
 * The owner's own web server (`web` in ~/.config/pi/mcp.json, pi-web-access): it searches and fetches pages. By full
 * name, as an MCP server doesn't say which of its tools act; a new tool there stays refused until it is added.
 */
export const OWNERS_LOOKUPS = ["web_search", "fetch_content", "get_search_content"].map((tool) => `mcp__web__${tool}`);

/** Code mode itself only runs scripts; each tool a script calls is checked again under its own name. */
export const READING_TOOLS: ReadonlySet<string> = new Set([
	"read",
	CODEMODE_TOOL_NAME,
	...OWNERS_LOOKUPS,
	...Object.entries(BY_NAMESPACE).flatMap(([namespace, verbs]) => verbs.map((verb) => `${namespace}__${verb}`)),
]);

export function refusal(tool: string): string {
	return (
		`${tool} is not available in a side chat, which only reads and looks things up. Answer without it; if ` +
		"something should be done, say what, so the person can ask for it in the main chat."
	);
}
