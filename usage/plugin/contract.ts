// The plugin's declarations, imported by every facet. No token, account id or provider answer has a place in any of
// them: a reading is percents and times, a failure one of a fixed set of reasons.

import {
	arr,
	bool,
	EpochMs,
	int,
	listOf,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";

/**
 * The usage page: one thing in Pi, so it opens inside the coding app beside its rail, as a document does. It holds
 * nothing (`Usage` does); its Read is Admin's, and `Usage` itself admits owners only.
 */
export const UsagePageKind = usagePlugin.thing("page", {
	version: 1,
	ticks: { read: { label: messages.message("tickRead"), for: "people" } },
	seed: { name: "Usage", input: {} },
	input: obj({}),
});

/** The page's view. */
export const UsageView = usagePlugin.view("usage");

/** One limit of a plan: its length in hours when the provider says it, and the model it is for when it is for one. */
export const LimitWindow = obj({
	id: str(),
	hours: opt(num()),
	model: opt(str()),
	usedPercent: num({ min: 0, max: 100 }),
	resetsAt: opt(EpochMs),
});
export type LimitWindow = Static<typeof LimitWindow>;

/** Why a provider has no fresh reading. `unsupported`: it has no way to report limits; the others may pass. */
export const LimitProblem = oneOf(
	"unsupported",
	"signInAgain",
	"configured",
	"noAuth",
	"refused",
	"noPlan",
	"rateLimited",
	"unreachable",
	"failed",
	"unreadable",
	"noLimits",
);
export type LimitProblem = Static<typeof LimitProblem>;

/** A sign-in to a plan: its last good reading (`readAt`, `windows`) and why there is no newer one (`problem`). */
export const PlanLimits = obj({
	provider: ProviderId,
	/** The plan as people say it ("Claude"). */
	plan: str(),
	/** The sign-in's own name in Pi. */
	name: str(),
	windows: arr(LimitWindow),
	readAt: opt(EpochMs),
	problem: opt(LimitProblem),
	/** The HTTP status behind `refused` and `failed`. */
	status: opt(int()),
	/** When the provider may be asked again after `rateLimited`. */
	retryAt: opt(EpochMs),
});
export type PlanLimits = Static<typeof PlanLimits>;

/** What Pi used of one model in one hour (`hour`: hours since 1970). `provider` is empty for a tool's own spend. */
export const SpendRow = obj({
	hour: int(),
	provider: str(),
	name: str(),
	model: str(),
	input: num(),
	output: num(),
	cacheRead: num(),
	cacheWrite: num(),
	cost: num(),
});
export type SpendRow = Static<typeof SpendRow>;

/** The owner's view. While it is held and reading is on, the limits are read again every few minutes. */
export const Usage = usagePlugin.remote("usage", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** Whether the owner lets Pi ask the providers. */
		on: bool(),
		plans: arr(PlanLimits),
		/** When Pi began counting its own use; 0: nothing counted yet. */
		since: EpochMs,
		hours: listOf(SpendRow),
	},
	methods: {
		setOn: method(obj({ on: bool() })),
		refresh: method(obj({})),
	},
});

/** One line of a conversation's ledger: everything it ever used of `key` (`provider/model`, or `/tool`). */
export const LedgerLine = obj({
	key: str({ min: 1, max: 500 }),
	input: num({ min: 0 }),
	output: num({ min: 0 }),
	cacheRead: num({ min: 0 }),
	cacheWrite: num({ min: 0 }),
	cost: num({ min: 0 }),
});
export type LedgerLine = Static<typeof LedgerLine>;

/** What an agent is told of one plan, in words it can pass on. */
export const PlanForAgents = obj({
	provider: ProviderId,
	plan: str(),
	name: str(),
	limits: arr(obj({ limit: str(), usedPercent: num(), leftPercent: num(), resetsAt: opt(str()) })),
	readAt: opt(str()),
	problem: opt(str()),
});

/** A session worker's side: its agents' question, and its conversations' ledgers. */
export const SessionUsage = usagePlugin.remote("session", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		limits: method(obj({}), obj({ plans: arr(PlanForAgents), note: str() })),
		report: method(obj({ conversation: str({ min: 1, max: 200 }), ledger: arr(LedgerLine, { max: 500 }) })),
	},
});

export const USAGE_SWITCHES = ["limits"] as const;

/** The agents' tool (`local__usage__tools__limits`). */
export const UsageToolsKind = usagePlugin.thing("tools", toolSwitches(USAGE_SWITCHES, "Usage"));
