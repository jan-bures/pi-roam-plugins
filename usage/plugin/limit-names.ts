// What a limit is called, and which one matters most. Shared by the page and the agents' tool.
import type { LimitWindow, PlanLimits } from "./contract.ts";

const WEEK = 7 * 24;

/** "5-hour", "Weekly", "Weekly Opus"; a length the provider didn't say is never guessed. */
export function limitName({ id, hours, model }: LimitWindow): string {
	const span = hours === undefined ? (id === "secondary" ? "Second limit" : "Main limit") : spanName(hours);
	return model === undefined ? span : `${span} ${model}`;
}

function spanName(hours: number): string {
	if (hours === WEEK) return "Weekly";
	if (hours >= 28 * 24 && hours <= 31 * 24) return "Monthly";
	if (hours >= 48 && hours % 24 === 0) return `${hours / 24}-day`;
	return hours >= 1 ? `${Math.round(hours)}-hour` : `${Math.round(hours * 60)}-minute`;
}

/** Whether `window`'s percent still says something at `now`: past its reset it is an old window's. */
export function isCurrent(window: LimitWindow, now: number): boolean {
	return window.resetsAt === undefined || window.resetsAt > now;
}

/** The fullest limit of `plan` at `now`. */
export function tightest(plan: PlanLimits, now: number): LimitWindow | undefined {
	return plan.windows
		.filter((window) => isCurrent(window, now))
		.reduce<LimitWindow | undefined>(
			(most, window) => (most === undefined || window.usedPercent > most.usedPercent ? window : most),
			undefined,
		);
}
