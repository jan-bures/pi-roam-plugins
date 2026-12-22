// A session worker's side: the agents' tool, and each conversation's ledger (Durable's `pi.usage`) reported while the
// session runs. A ledger is read before each model request (so the first report is a starting point without that
// request) and after each run; a session nobody runs uses nothing, so none is ever woken for this.

import {
	agentTool,
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	obj,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationId,
	chord,
	defineExtension,
	GenerationTask,
	hook,
	type RunEndApi,
	UsageDoc,
	type UsageState,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	HarnessPlugins,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type LedgerLine, PlanForAgents, SessionUsage, USAGE_SWITCHES, UsageToolsKind } from "./contract.ts";
import { usagePlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	// A registry is read from an object's `self`, so the reports come from an object of their own.
	contribute(host, usagePlugin.id("ledger-reports"), (part) => {
		part.contribute(HarnessPlugins, [ledgerReports(part.registry(WorkerRuntime).value.host)]);
	});
	switchedTools(self, UsageToolsKind, [limitsTool()]);
	switchesTools(self, UsageToolsKind, {
		description:
			"Usage: how much of the person's Claude, Codex and OpenCode Go plans is used, and when limits reset.",
		names: USAGE_SWITCHES,
		seed: "Usage",
	});
});

function limitsTool() {
	return defineTool({
		name: agentTool(UsageToolsKind.name, "limits"),
		description:
			"The plan limits of the model subscriptions this session may use: per plan each limit (5-hour, weekly, per " +
			"model) with the percent used and left and when it resets (UTC), when it was read, and a `problem` when it " +
			"couldn't be read. Costs no model quota; the providers are asked at most every few minutes. Read `note`.",
		parameters: obj({}),
		structuredOutputSchema: obj({ plans: arr(PlanForAgents), note: str() }),
		replay: "safe",
		execute: async (_args, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(SessionUsage, {})).limits({}, ctx), context)),
	});
}

function ledgerReports(host: WorkerRuntime["host"]) {
	// In order, so a later ledger never arrives before an earlier one.
	let sending: Promise<void> = Promise.resolve();
	const report = async (api: Pick<RunEndApi, "snapshot">, id: ConversationId, context: Context) => {
		const ledger = linesOf(await api.snapshot(UsageDoc, id, context));
		// Not awaited: a model request never waits for the count.
		sending = sending.then(() =>
			host
				.root(
					async (ctx) => (await ctx.get(SessionUsage, {})).report({ conversation: String(id), ledger }, ctx),
					BACKGROUND_CONTEXT,
				)
				.then(
					() => {},
					(error: unknown) => reportError("usage: reporting a conversation's use", error, BACKGROUND_CONTEXT),
				),
		);
	};
	return defineExtension({
		name: usagePlugin.id("ledger"),
		hooks: [
			hook(GenerationTask, {
				beforeRequest: async (_request, api, context) => {
					await report(api, api.conversationId, context);
					return undefined;
				},
				onRunEnd: (_end, api, context) => report(api, api.conversationId, context),
			}),
		],
	});
}

function linesOf(ledger: Readonly<UsageState> | undefined): LedgerLine[] {
	const line = (key: string, usage: UsageState["models"][string]): LedgerLine => ({
		key,
		input: usage.input,
		output: usage.output,
		cacheRead: usage.cacheRead,
		cacheWrite: usage.cacheWrite,
		cost: usage.cost.total,
	});
	return [
		...Object.entries(ledger?.models ?? {}).map(([key, usage]) => line(key, usage)),
		// A tool's spend names no model: kept under the tool.
		...Object.entries(ledger?.tools ?? {}).map(([tool, usage]) => line(`/${tool}`, usage)),
	];
}
