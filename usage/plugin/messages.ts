// The texts people read.
import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { limitName } from "./limit-names.ts";
import { usagePlugin } from "./plugin.ts";

const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const DAY_CLOCK: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", ...CLOCK };
const DAY: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
const TOKENS: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
const MINUTE = 60_000;

/** "2 h 5 min", "3 days 4 h": two units at most, never "0 min" while time is left. */
function duration(ms: number): string {
	const minutes = Math.max(1, Math.ceil(ms / MINUTE));
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const rest = minutes % 60;
	const parts =
		days > 0
			? [days === 1 ? "1 day" : `${days} days`, hours > 0 ? `${hours} h` : ""]
			: [hours > 0 ? `${hours} h` : "", rest > 0 ? `${rest} min` : ""];
	return parts.filter((part) => part !== "").join(" ");
}

/** A moment: its time today, else with its day. */
function moment(at: number, now: number): string {
	const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
	return formatTime(at, sameDay ? CLOCK : DAY_CLOCK);
}

const percent = (used: number) => `${formatNumber(used, { maximumFractionDigits: 0 })}%`;

export const messages = usagePlugin.messages({
	en: {
		title: "Usage",
		tickRead: "Read",
		loading: "Loading…",
		notYours: "Only the owner of this Pi sees its usage.",

		limits: "Plan limits",
		limit: limitName,
		percent,
		used: (used: number) => `${percent(used)} used`,
		almost: "almost used up",
		full: "used up",
		resets: (at: number, now: number) => `Resets in ${duration(at - now)} (${moment(at, now)})`,
		hasReset: "This limit has reset since. The next reading shows it.",
		noReset: "No reset time reported",
		read: (at: number, now: number) => `Read at ${moment(at, now)}`,
		notRead: "Not read yet",
		reading: "Reading…",
		refresh: "Refresh",
		settings: "Settings",
		unavailable: (why: string) => `Unavailable: ${why}`,
		noPlans: "No Claude, Codex or OpenCode Go sign-in in this Pi. Add one under Settings, Model provider.",
		signInAgain: "this sign-in has expired. Sign in again in its Settings.",
		configured: "this provider has an address, header or key of its own, so its plan isn't asked.",
		noAuth: "Pi couldn't use this sign-in.",
		refused: (status: number) => `the provider refused the request (HTTP ${status}).`,
		noPlan: "this account has no such plan.",
		rateLimited: (until: number, now: number) => `the provider asked to wait. Next try after ${moment(until, now)}.`,
		unreachable: "the provider couldn't be reached.",
		failed: (status: number) => `the provider answered with an error (HTTP ${status}).`,
		unreadable: "the provider's answer couldn't be read. It may have changed its format.",
		noLimits: "the provider reported no limits.",
		unsupported: "Doesn't report limits",

		readLimits: "Read plan limits",
		readLimitsOff: "Off: nothing is asked of any provider, and no limits are known.",
		readLimitsOn: "On: read about every five minutes while you look at Pi, or when an agent asks.",
		consentSends:
			"When on, this Pi's server sends each sign-in's access token (OpenCode Go: its key) to that sign-in's own provider, and nothing else:",
		consentClaude: "Claude: api.anthropic.com/api/oauth/usage",
		consentCodex: "Codex: chatgpt.com/backend-api/wham/usage, with your ChatGPT account id",
		consentOpenCode: "OpenCode Go: opencode.ai/zen/go/v1/usage",
		consentRest:
			"These are the providers' own addresses, but they are undocumented: they can change or refuse at any time. Reading uses none of your plan. No page, agent or log gets a token, only percents and times.",

		spend: "Used by Pi",
		spendNote:
			"What this Pi's own sessions used, at API prices. A plan doesn't bill these amounts, and use in other apps isn't here.",
		since: (at: number, now: number) => `Counted since ${moment(at, now)}.`,
		range: "Range",
		range24: "24 hours",
		range7: "7 days",
		range30: "30 days",
		nothingUsed: "Nothing used in this time.",
		byModel: "By model",
		byDay: "By day",
		day: "Day",
		model: "Model",
		tokens: "Tokens",
		cost: "Cost",
		total: "Total",
		tool: (name: string) => `${name} (tool)`,
		tokenCount: (count: number) => formatNumber(count, TOKENS),
		money: (amount: number) => (amount > 0 && amount < 0.01 ? "<$0.01" : formatNumber(amount, DOLLARS)),
		dayName: (at: number) => formatTime(at, DAY),

		figure: (plan: string, used: number) => `${plan} ${percent(used)}`,
		figureName: (plan: string, limit: string, used: number) => `Usage: ${plan}, ${limit}, ${percent(used)} used`,
		detailsTitle: "Plan limits",

		kindTitle: "Usage for agents",
		toolsNote: "Agents can read how much of your plans is left.",
		toolsHidden: "Disabled here: agents here and below can't read plan limits.",
		toolLimits: "Read plan limits",
		toolLimitsNote: "Works only while the owner has reading switched on on the Usage page.",
	},
});
