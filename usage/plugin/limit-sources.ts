// Where each plan's limits come from: one GET per provider, and what its answer means. The addresses and shapes are
// undocumented, so everything is checked: a value that isn't plainly a percent or a
// time is left out, never guessed.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { LimitWindow } from "./contract.ts";

/** A plan people sign in to: its pi-ai provider, how that sign-in is made, and how its limits are read, if at all. */
export type LimitSource = {
	readonly providerType: string;
	readonly method: "oauth" | "api_key";
	readonly plan: string;
	readonly read?: {
		readonly url: string;
		/** The request's headers for access token `token`; undefined when the token isn't one of this plan's. */
		readonly headers: (token: string) => Record<string, string> | undefined;
		readonly parse: (body: unknown, now: number) => LimitWindow[];
		/** The status that says "this account has no plan" rather than "not allowed". */
		readonly noPlanStatus?: number;
	};
};

// Says who asks. Claude's endpoint is known to answer 429 to some clients that aren't Claude Code; Pi doesn't pose
// as it, and shows that answer instead.
const USER_AGENT = "pi-roam-usage/0.1";

const HOUR_S = 60 * 60;
const WEEK_H = 7 * 24;

export const LIMIT_SOURCES: readonly LimitSource[] = [
	{
		providerType: "anthropic",
		method: "oauth",
		plan: "Claude",
		read: {
			url: "https://api.anthropic.com/api/oauth/usage",
			headers: (token) => ({
				accept: "application/json",
				authorization: `Bearer ${token}`,
				"anthropic-beta": "oauth-2025-04-20",
				"user-agent": USER_AGENT,
			}),
			parse: claudeLimits,
		},
	},
	{
		providerType: "openai-codex",
		method: "oauth",
		plan: "Codex",
		read: {
			url: "https://chatgpt.com/backend-api/wham/usage",
			headers: (token) => {
				const account = chatgptAccount(token);
				if (account === undefined) return undefined;
				return {
					accept: "application/json",
					authorization: `Bearer ${token}`,
					"chatgpt-account-id": account,
					"user-agent": USER_AGENT,
				};
			},
			parse: codexLimits,
		},
	},
	{
		providerType: "opencode-go",
		method: "api_key",
		plan: "OpenCode Go",
		read: {
			url: "https://opencode.ai/zen/go/v1/usage",
			headers: (token) => ({
				accept: "application/json",
				authorization: `Bearer ${token}`,
				"user-agent": USER_AGENT,
			}),
			parse: openCodeGoLimits,
			noPlanStatus: 403,
		},
	},
	// xAI has an address too, but it answers the Grok CLI only: asking would mean posing as it.
	{ providerType: "xai", method: "oauth", plan: "Grok" },
	{ providerType: "openai", method: "oauth", plan: "ChatGPT" },
	{ providerType: "github-copilot", method: "oauth", plan: "GitHub Copilot" },
	{ providerType: "kimi-coding", method: "oauth", plan: "Kimi" },
];

/** Claude: `five_hour` and `seven_day` (`utilization` 0 to 100), and `limits` of kind `weekly_scoped` per model. */
export function claudeLimits(body: unknown): LimitWindow[] {
	const answer = record(body);
	const windows: LimitWindow[] = [];
	for (const [id, hours] of [
		["five_hour", 5],
		["seven_day", WEEK_H],
	] as const) {
		const window = record(answer[id]);
		add(windows, { id, hours }, window.utilization, isoTime(window.resets_at));
	}
	for (const entry of list(answer.limits)) {
		const limit = record(entry);
		const model = label(record(record(limit.scope).model).display_name);
		if (limit.kind !== "weekly_scoped" || model === undefined) continue;
		add(windows, { id: `weekly:${model}`, hours: WEEK_H, model }, limit.percent, isoTime(limit.resets_at));
	}
	return windows;
}

/** Codex: `rate_limit`'s primary and secondary windows, their length in seconds, their reset as a time or a delay. */
export function codexLimits(body: unknown, now: number): LimitWindow[] {
	const limits = record(record(body).rate_limit);
	const windows: LimitWindow[] = [];
	for (const id of ["primary", "secondary"] as const) {
		const window = record(limits[`${id}_window`]);
		const seconds = positive(window.limit_window_seconds);
		const at = positive(window.reset_at);
		const after = positive(window.reset_after_seconds);
		const resetsAt = at !== undefined ? time(at * 1000) : after !== undefined ? time(now + after * 1000) : undefined;
		add(
			windows,
			{ id, ...(seconds === undefined ? {} : { hours: seconds / HOUR_S }) },
			window.used_percent,
			resetsAt,
		);
	}
	return windows;
}

/** OpenCode Go: `usage`'s rolling (5 hours), weekly and monthly windows. */
export function openCodeGoLimits(body: unknown): LimitWindow[] {
	const usage = record(record(body).usage);
	const windows: LimitWindow[] = [];
	for (const [id, hours] of [
		["rolling", 5],
		["weekly", WEEK_H],
		["monthly", 30 * 24],
	] as const) {
		const window = record(usage[id]);
		add(windows, { id, hours }, window.percent, isoTime(window.resetsAt));
	}
	return windows;
}

/** Adds the window when `percent` is one: a number from 0 up (a little over 100 is a full window). */
function add(
	windows: LimitWindow[],
	window: Pick<LimitWindow, "id" | "hours" | "model">,
	percent: unknown,
	resetsAt: EpochMs | undefined,
): void {
	if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0) return;
	if (windows.some(({ id }) => id === window.id)) return;
	windows.push({ ...window, usedPercent: Math.min(percent, 100), ...(resetsAt === undefined ? {} : { resetsAt }) });
}

function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function list(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value.slice(0, 50) : [];
}

function positive(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** A model's name as shown: short, one line. */
function label(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const text = value.replace(/\s+/g, " ").trim();
	return text === "" || text.length > 60 ? undefined : text;
}

function isoTime(value: unknown): EpochMs | undefined {
	return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) ? time(Date.parse(value)) : undefined;
}

/** `ms` as a time: whole milliseconds a date can hold. */
function time(ms: number): EpochMs | undefined {
	return ms > 0 && ms <= 8_640_000_000_000_000 ? (Math.round(ms) as EpochMs) : undefined;
}

/** The account a ChatGPT access token names, which Codex's address wants beside it (as pi-ai reads it). */
function chatgptAccount(token: string): string | undefined {
	try {
		const claims = record(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")));
		const account = record(claims["https://api.openai.com/auth"]).chatgpt_account_id;
		return typeof account === "string" && /^[\w-]{1,100}$/.test(account) ? account : undefined;
	} catch {
		return undefined;
	}
}
