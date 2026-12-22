// The agents' tools, behind code mode in `local__secrets__tools`.

import {
	agentTool,
	arr,
	type Context,
	contribute,
	defineFacet,
	described,
	invalid,
	obj,
	opt,
	SessionRequestReceipt,
	str,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	SessionHarness,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { pageUrl } from "./ask.ts";
import {
	RequestKey,
	SECRET_SWITCHES,
	SecretField,
	SecretFiles,
	SecretFilesAnswer,
	SecretRequest,
	SecretToolsKind,
} from "./contract.ts";
import { secretsPlugin } from "./plugin.ts";

const DESCRIPTION =
	"Secrets: ask a person for an API key, token or password in a private card. Never ask for one in chat, with `ask` or a widget.";
const INSTRUCTIONS =
	"`request` shows the card and returns at once: end your turn if you can't go on without it. Once the notice says " +
	"resolved, `files` gives each value's file. Read a file only inside the command that needs it; never print, log or " +
	"commit a value.";

export default defineFacet((host, self) => {
	// A registry is read from an object's `self`, so the tools come from an object of their own.
	contribute(host, secretsPlugin.id("agent-tools"), (part) => {
		const harness = part.registry(SessionHarness);
		switchedTools(part, SecretToolsKind, [
			requestTool(async (conversation, context) => harness.value?.location(conversation, context)),
			filesTool(),
		]);
	});
	switchesTools(self, SecretToolsKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: SECRET_SWITCHES,
		seed: "Secret requests",
	});
});

/** Where a conversation works now; none when it works nowhere. */
type LocationOf = (conversation: ConversationKey, context: Context) => Promise<Location | undefined>;

function requestTool(locationOf: LocationOf) {
	return defineTool({
		name: agentTool(SecretToolsKind.name, "request"),
		description:
			"Asks the people of this session for a secret only they can give (an API key, a token, a login, a sudo " +
			"password) in a private card: masked fields, never in chat. Not for access you already have. `label` names " +
			"it; `fields` are the values wanted, each `name` an environment variable's name; `secret: false` shows a " +
			"field as typed (a user name); `url` is the page where they get it. Returns `{ request, status }` at once; " +
			"this conversation gets a notice when it settles, then call `files`. Only for work on Pi's own machine.",
		parameters: obj({
			label: described(str({ min: 1, max: 120 }), "What is needed, for the card's title."),
			fields: described(arr(SecretField, { min: 1, max: 8 }), "The values wanted."),
			url: opt(described(str({ max: 2000 }), "The http(s) page where the person gets it.")),
			why: described(str({ min: 1, max: 4000 }), "What you need it for and what access it should have."),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async ({ why, ...input }, api, context) => {
			if (new Set(input.fields.map(({ name }) => name)).size !== input.fields.length)
				throw invalid("args", "secrets: two fields have the same name");
			if (input.fields.every(({ optional }) => optional === true))
				throw invalid("args", "secrets: at least one field must be required");
			if (input.url !== undefined && pageUrl(input.url) === undefined)
				throw invalid("args", "secrets: url must be an http or https address");
			const location = await locationOf(conversationKey(api.conversationId), context);
			const reaches =
				location !== undefined &&
				(await chord(
					async (ctx) => (await ctx.get(SecretFiles, {})).reaches({ machine: location.machine }, ctx),
					context,
				));
			// Asked before a person types anything: a file on Pi's machine is no use to commands elsewhere.
			if (!reaches)
				throw invalid(
					"args",
					"secrets: this conversation doesn't work on Pi's own machine, where secrets are saved; ask the person " +
						"to set the secret up on the other machine themselves, not in chat",
				);
			return answered(await raiseAsAgents(SecretRequest, { input, why }, context));
		},
	});
}

function filesTool() {
	return defineTool({
		name: agentTool(SecretToolsKind.name, "files"),
		description:
			"The files of a secret request this session raised (`request` from the request tool's answer): `files` maps " +
			"each field saved to its file's path (an optional field left empty is missing), readable until `expiresAt`. " +
			'Use one as `API_KEY="$(cat "$path")" some-command`, or for sudo `sudo -S -p \'\' some-command < "$path"`. ' +
			"Never print a value or read a file with the read tool. `note` says what to do next.",
		parameters: obj({ request: RequestKey }),
		structuredOutputSchema: SecretFilesAnswer,
		replay: "safe",
		execute: async ({ request }, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(SecretFiles, {})).find({ request }, ctx), context)),
	});
}
