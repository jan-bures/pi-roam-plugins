// What Pi used in a range, added up per model and per day in the reader's time zone.
import type { SpendRow } from "./contract.ts";

const HOUR_MS = 60 * 60 * 1000;

export type ModelTotal = {
	readonly key: string;
	readonly model: string;
	readonly name: string;
	readonly tool: boolean;
	readonly tokens: number;
	readonly cost: number;
};
export type DayTotal = { readonly day: number; readonly models: readonly ModelTotal[] };
export type Totals = {
	readonly tokens: number;
	readonly cost: number;
	readonly models: readonly ModelTotal[];
	/** The newest first; `day` is its midnight. */
	readonly days: readonly DayTotal[];
};

/** The totals of `rows` for the last 24 hours (`days` 1), or for today and the `days - 1` days before it. */
export function totalsOf(rows: readonly SpendRow[], days: 1 | 7 | 30, now: number): Totals {
	const from = days === 1 ? now - 24 * HOUR_MS : midnight(now, 1 - days);
	const shown = rows.filter(({ hour }) => (hour + 1) * HOUR_MS > from);
	const byDay = Map.groupBy(shown, ({ hour }) => midnight(hour * HOUR_MS, 0));
	const models = modelsOf(shown);
	return {
		tokens: models.reduce((sum, { tokens }) => sum + tokens, 0),
		cost: models.reduce((sum, { cost }) => sum + cost, 0),
		models,
		days: [...byDay].sort(([a], [b]) => b - a).map(([day, inDay]) => ({ day, models: modelsOf(inDay) })),
	};
}

/** The midnight that began the day of `at`, `days` away. */
function midnight(at: number, days: number): number {
	const date = new Date(at);
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

function modelsOf(rows: readonly SpendRow[]): ModelTotal[] {
	return [...Map.groupBy(rows, ({ provider, model }) => `${provider}/${model}`)]
		.map(([key, own]) => ({
			key,
			model: own[0]!.model,
			// A renamed provider: its name now.
			name: own.at(-1)!.name,
			tool: own[0]!.provider === "",
			tokens: own.reduce((sum, row) => sum + row.input + row.output + row.cacheRead + row.cacheWrite, 0),
			cost: own.reduce((sum, row) => sum + row.cost, 0),
		}))
		.sort((a, b) => b.cost - a.cost || b.tokens - a.tokens);
}
