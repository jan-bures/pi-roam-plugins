// Reads the plans' limits, gently: each provider at most once per `POLL_MS`, later after each failure, one pass at a
// time whoever asks. A token lives in one request's local variables; what leaves here is percents, times and a reason
// from a fixed list, never a provider's words or an error's text.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { LimitProblem, LimitWindow, PlanLimits } from "./contract.ts";
import type { LimitSource } from "./limit-sources.ts";

export const POLL_MS = 5 * 60 * 1000;
/** The shortest time between two requests a person's Refresh makes. */
export const REFRESH_GAP_MS = 30 * 1000;
const LONGEST_WAIT_MS = 60 * 60 * 1000;
const LONGEST_HOLD_MS = 24 * 60 * 60 * 1000;
const REQUEST_MS = 15 * 1000;
const ANSWER_MAX = 256 * 1024;

/** A sign-in to a plan, and how to get one request's token from Pi (or why there is none). */
export type FoundPlan = {
	readonly provider: ProviderId;
	readonly name: string;
	readonly source: LimitSource;
	readonly authorize: () => Promise<{ readonly token: string } | { readonly problem: LimitProblem }>;
};

type Outcome =
	| { readonly windows: LimitWindow[] }
	| { readonly problem: LimitProblem; readonly status?: number; readonly retryAfterMs?: number };

type Entry = { limits: PlanLimits; askedAt: number; dueAt: number; heldUntil: number; failures: number };

export class LimitsReader {
	readonly #show: (plans: PlanLimits[]) => void;
	readonly #now: () => number;
	#entries = new Map<ProviderId, Entry>();
	#pass: Promise<void> | undefined;
	// Raised when reading is turned off, so a pass under way shows nothing any more.
	#generation = 0;

	constructor(show: (plans: PlanLimits[]) => void, now: () => number = Date.now) {
		this.#show = show;
		this.#now = now;
	}

	/** Reads what is due of the plans `find` lists; with `force` also what isn't, short of a provider's own hold. */
	read(find: () => Promise<readonly FoundPlan[]>, force: boolean): Promise<void> {
		this.#pass ??= this.#read(find, force).finally(() => {
			this.#pass = undefined;
		});
		return this.#pass;
	}

	/** Drops every reading. */
	forget(): void {
		this.#generation++;
		this.#pass = undefined;
		this.#entries = new Map();
		this.#show([]);
	}

	async #read(find: () => Promise<readonly FoundPlan[]>, force: boolean): Promise<void> {
		const generation = this.#generation;
		const found = await find();
		if (generation !== this.#generation) return;
		const before = this.#entries;
		this.#entries = new Map(
			found.map((plan) => [plan.provider, { ...(before.get(plan.provider) ?? NEW), limits: shown(plan, before) }]),
		);
		await Promise.all(
			found.map(async (plan) => {
				const entry = this.#entries.get(plan.provider)!;
				if (plan.source.read === undefined || !this.#wanted(entry, force)) return;
				entry.askedAt = this.#now();
				const outcome = await this.#ask(plan, generation);
				if (generation === this.#generation) this.#settle(entry, outcome);
			}),
		);
		if (generation === this.#generation) this.#show([...this.#entries.values()].map(({ limits }) => limits));
	}

	#wanted({ askedAt, dueAt, heldUntil }: Entry, force: boolean): boolean {
		const now = this.#now();
		return now >= heldUntil && (now >= dueAt || (force && now - askedAt >= REFRESH_GAP_MS));
	}

	#settle(entry: Entry, outcome: Outcome): void {
		const now = this.#now();
		const { problem: _problem, status: _status, retryAt: _retryAt, ...limits } = entry.limits;
		if ("windows" in outcome) {
			entry.failures = 0;
			entry.dueAt = now + POLL_MS;
			entry.limits = { ...limits, windows: outcome.windows, readAt: now as EpochMs };
			return;
		}
		entry.failures++;
		const wait = Math.min(POLL_MS * 2 ** Math.min(entry.failures, 10), LONGEST_WAIT_MS);
		entry.dueAt = now + wait;
		if (outcome.problem === "rateLimited")
			entry.heldUntil = now + Math.max(wait, Math.min(outcome.retryAfterMs ?? 0, LONGEST_HOLD_MS));
		entry.limits = {
			...limits,
			problem: outcome.problem,
			...(outcome.status === undefined ? {} : { status: outcome.status }),
			...(outcome.problem === "rateLimited" ? { retryAt: entry.heldUntil as EpochMs } : {}),
		};
	}

	async #ask({ source, authorize }: FoundPlan, generation: number): Promise<Outcome> {
		const read = source.read!;
		const auth = await authorize();
		if ("problem" in auth) return auth;
		const headers = read.headers(auth.token);
		if (headers === undefined) return { problem: "noAuth" };
		// Turned off while the sign-in was fetched: nothing is sent.
		if (generation !== this.#generation) return { problem: "noAuth" };
		let response: Response;
		let text: string;
		try {
			// A redirect would carry the token elsewhere.
			response = await fetch(read.url, { headers, redirect: "error", signal: AbortSignal.timeout(REQUEST_MS) });
			if (!response.ok) {
				// Its words are nobody's here.
				response.body?.cancel().catch(() => {});
				return refusal(response, read.noPlanStatus, this.#now());
			}
			text = await limited(response);
		} catch {
			return { problem: "unreachable" };
		}
		// An answer echoing the token is not one of ours to show anything of.
		if (text.includes(auth.token)) return { problem: "unreadable" };
		let body: unknown;
		try {
			body = JSON.parse(text);
		} catch {
			return { problem: "unreadable" };
		}
		const windows = read.parse(body, this.#now());
		return windows.length === 0 ? { problem: "noLimits" } : { windows };
	}
}

const NEW = { askedAt: Number.NEGATIVE_INFINITY, dueAt: 0, heldUntil: 0, failures: 0 };

/** `plan` as shown before it is asked: its last reading under its name now. */
function shown({ provider, name, source }: FoundPlan, before: ReadonlyMap<ProviderId, Entry>): PlanLimits {
	const last = before.get(provider)?.limits ?? { windows: [] };
	const problem = source.read === undefined ? ({ problem: "unsupported" } as const) : {};
	return { ...last, ...problem, provider, name, plan: source.plan };
}

function refusal({ status, headers }: Response, noPlanStatus: number | undefined, now: number): Outcome {
	if (status === noPlanStatus) return { problem: "noPlan" };
	if (status === 429) {
		const retryAfterMs = retryAfter(headers.get("retry-after"), now);
		return { problem: "rateLimited", ...(retryAfterMs === undefined ? {} : { retryAfterMs }) };
	}
	return { problem: status === 401 || status === 403 ? "refused" : "failed", status };
}

/** `Retry-After`: seconds, or a date. */
function retryAfter(value: string | null, now: number): number | undefined {
	if (value === null) return undefined;
	const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
	return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

/** The answer's text; a body far larger than these answers are is refused. */
async function limited(response: Response): Promise<string> {
	const decoder = new TextDecoder();
	let size = 0;
	let text = "";
	for await (const chunk of response.body ?? []) {
		size += chunk.byteLength;
		if (size > ANSWER_MAX) throw new Error("usage: the answer is too large");
		text += decoder.decode(chunk, { stream: true });
	}
	return text + decoder.decode();
}
