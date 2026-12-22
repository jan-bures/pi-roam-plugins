// What the agents' tool answers: a plan's limits in plain English, with nothing left to interpret.

import type { Static } from "@earendil-works/pi-roam/v1";
import type { LimitProblem, PlanForAgents, PlanLimits } from "./contract.ts";
import { isCurrent, limitName } from "./limit-names.ts";

const PROBLEMS: Record<LimitProblem, string> = {
	unsupported: "This provider doesn't report limits.",
	signInAgain: "It needs a sign-in again, in its Settings.",
	configured: "It uses an address or key of its own, so its plan isn't asked.",
	noAuth: "Pi couldn't use this sign-in.",
	refused: "The provider refused the request.",
	noPlan: "This account has no such plan.",
	rateLimited: "The provider asked to wait before reading limits again.",
	unreachable: "The provider could not be reached.",
	failed: "The provider answered with an error.",
	unreadable: "The provider's answer could not be read.",
	noLimits: "The provider reported no limits.",
};

export const OFF_NOTE =
	"Reading plan limits is switched off, so nothing is known. The owner can turn it on on the Usage page; don't guess.";
export const ON_NOTE =
	"Percents are the providers' own. A plan with a `problem` has old limits (see `readAt`) or none: say so, never guess.";

export function forAgents(plan: PlanLimits, now: number): Static<typeof PlanForAgents> {
	return {
		provider: plan.provider,
		plan: plan.plan,
		name: plan.name,
		// A limit past its reset says nothing about now.
		limits: plan.windows
			.filter((window) => isCurrent(window, now))
			.map((window) => ({
				limit: limitName(window),
				usedPercent: Math.round(window.usedPercent * 10) / 10,
				leftPercent: Math.round((100 - window.usedPercent) * 10) / 10,
				...(window.resetsAt === undefined ? {} : { resetsAt: new Date(window.resetsAt).toISOString() }),
			})),
		...(plan.readAt === undefined ? {} : { readAt: new Date(plan.readAt).toISOString() }),
		...(plan.problem === undefined ? {} : { problem: PROBLEMS[plan.problem] }),
	};
}
