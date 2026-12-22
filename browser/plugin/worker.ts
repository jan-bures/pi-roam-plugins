// The browser on a session's worker: the agents' tools, and what a picked element in a message expands to.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { BROWSER_SWITCHES, BrowserToolsKind } from "./contract.ts";
import { pickMentions } from "./pick-worker.ts";
import { browserPlugin } from "./plugin.ts";
import { browserTools, DESCRIPTION, INSTRUCTIONS } from "./tools.ts";

export default defineFacet((host, self) => {
	switchesTools(self, BrowserToolsKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: BROWSER_SWITCHES,
		seed: "Browser tools",
	});
	// The session is read from a registry, which only an object's own `self` reaches.
	contribute(host, browserPlugin.id("agent-tools"), (own) => {
		const { session } = own.registry(WorkerRuntime).value;
		switchedTools(own, BrowserToolsKind, browserTools(session));
		pickMentions(own, session);
	});
});
