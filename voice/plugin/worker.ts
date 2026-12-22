// The agents' tool, behind code mode in `local__voice__tools`.

import { agentTool, bool, contribute, defineFacet, described, obj, str } from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { HangUp, VOICE_SWITCHES, VoiceToolsKind } from "./contract.ts";
import { voicePlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	contribute(host, voicePlugin.id("agent-tools"), (part) => {
		const { session } = part.registry(WorkerRuntime).value;
		switchedTools(part, VoiceToolsKind, [
			defineTool({
				name: agentTool(VoiceToolsKind.name, "hang_up"),
				description:
					"Ends the voice call a person has with this session. `after_answer: false` ends it now, when that is all they " +
					"want; `true` once your answer to this turn was told to them. Does nothing when there is no call.",
				parameters: obj({ after_answer: described(bool(), "Whether your answer is told on the call first.") }),
				structuredOutputSchema: obj({ note: str() }),
				execute: async ({ after_answer: afterAnswer }, _api, context) => {
					await chord(async (ctx) => (await ctx.get(HangUp, { session })).ask({ afterAnswer }, ctx), context);
					return answered({
						note: afterAnswer
							? "The call ends once your answer was told."
							: "The call ended. Answer in a few words.",
					});
				},
			}),
		]);
	});
	switchesTools(self, VoiceToolsKind, {
		description: "Voice calls: end the call a person is on with you, when they want it to end.",
		instructions:
			"A message marked as said by voice comes from a live call. When its person wants the call to end, in whatever " +
			"words, or once some work is done, call `hang_up` at that point. Never tell them to do it themselves.",
		names: VOICE_SWITCHES,
		seed: "Voice calls",
	});
});
