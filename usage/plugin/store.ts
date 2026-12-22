// The plugin's tables: the owner's switch, what each conversation's ledger said last, and Pi's own use per hour.
//
// A ledger (Durable's `pi.usage`) only grows and has no times, so a session's worker reports it whole and the
// difference to the last report counts for the hour it arrives in. A conversation's first report is its starting
// point: what it used before this plugin saw it has no known day and isn't counted.

import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	lt,
	method,
	NO_TIME,
	num,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { LedgerLine, SpendRow } from "./contract.ts";
import { usagePlugin } from "./plugin.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** One day more than the page's longest range. */
const KEEP_HOURS = 31 * 24;
/** A ledger not heard of for so long starts anew when its conversation goes on. */
const KEEP_LEDGERS_MS = 90 * DAY_MS;
const STATE = { id: "usage" } as const;

const Settings = usagePlugin.table("settings", {
	version: 1,
	columns: { id: str(), on: bool(), since: EpochMs },
	key: ["id"],
});

const COUNTS = { input: num(), output: num(), cacheRead: num(), cacheWrite: num(), cost: num() };

/** Each conversation's ledger as reported last. The row with key "" says the conversation is known. */
const Ledgers = usagePlugin.table("ledgers", {
	version: 1,
	columns: { session: SessionId, conversation: str(), key: str(), ...COUNTS, at: EpochMs },
	key: ["session", "conversation", "key"],
});

const Hours = usagePlugin.table("hours", {
	version: 1,
	columns: { hour: int(), provider: str(), model: str(), name: str(), ...COUNTS },
	key: ["hour", "provider", "model"],
});

const Setting = obj({ on: bool(), since: EpochMs });

export const UsageStore = usagePlugin.local("store", {
	version: 1,
	params: {},
	members: {
		settings: queries(Setting, { one: obj({}) }),
		hours: queries(SpendRow, { all: obj({}) }),
		isOn: method(obj({}), bool()),
		setOn: method(obj({ on: bool() })),
		/** Counts what `ledger` grew by since its last report; `names` are the providers' names by id. */
		report: method(
			obj({
				session: SessionId,
				conversation: str(),
				ledger: arr(LedgerLine),
				names: arr(obj({ provider: str(), name: str() })),
			}),
		),
	},
});

const FIELDS = ["input", "output", "cacheRead", "cacheWrite", "cost"] as const;
type Counts = Record<(typeof FIELDS)[number], number>;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(UsageStore, (_params, self) => {
		const settings = self.table(Settings);
		const ledgers = self.table(Ledgers);
		const hours = self.table(Hours);
		let prunedAt = 0;
		return {
			settings: self.queries(
				settings,
				{ map: ({ on, since }) => ({ on, since }), reads: ["on", "since"] },
				{ one: (_args: object) => query(Settings).where((row) => eq(row.id, STATE.id)) },
			),
			hours: self.queries(
				hours,
				{
					map: ({ hour, provider, model, name, input, output, cacheRead, cacheWrite, cost }) => ({
						hour,
						provider,
						model,
						name,
						input,
						output,
						cacheRead,
						cacheWrite,
						cost,
					}),
					reads: ["hour", "provider", "model", "name", ...FIELDS],
				},
				// The key's order.
				{ all: (_args: object) => query(Hours) },
			),
			isOn: (_args, ctx) => self.tx(async (tx) => (await tx.get(settings, STATE))?.on ?? false, ctx),
			setOn: ({ on }, ctx) =>
				self.tx(async (tx) => {
					const since = (await tx.get(settings, STATE))?.since ?? NO_TIME;
					tx.put(settings, { ...STATE, on, since });
					return null;
				}, ctx),
			report: ({ session, conversation, ledger, names }, ctx) =>
				self.tx(async (tx) => {
					const now = epochNow();
					const hour = Math.floor(now / HOUR_MS);
					const setting = await tx.get(settings, STATE);
					const known = (await tx.get(ledgers, { session, conversation, key: "" })) !== undefined;
					const grown = [];
					for (const line of ledger) {
						const last = await tx.get(ledgers, { session, conversation, key: line.key });
						if (last !== undefined && FIELDS.every((field) => last[field] === line[field])) continue;
						const { provider, model } = split(line.key);
						const row = await tx.get(hours, { hour, provider, model });
						grown.push({ line, last, provider, model, row });
					}
					if (setting === undefined || setting.since === NO_TIME)
						tx.put(settings, { ...STATE, on: setting?.on ?? false, since: now });
					tx.put(ledgers, { session, conversation, key: "", ...ZERO, at: now });
					for (const { line, last, provider, model, row } of grown) {
						tx.put(ledgers, { session, conversation, ...line, at: now });
						if (!known) continue;
						const more = difference(line, last ?? ZERO);
						if (FIELDS.every((field) => more[field] === 0)) continue;
						const name = names.find((one) => one.provider === provider)?.name ?? row?.name ?? "";
						tx.put(hours, { hour, provider, model, name, ...sum(row ?? ZERO, more) });
					}
					if (now - prunedAt > DAY_MS) {
						prunedAt = now;
						tx.deleteWhere(hours, (row) => lt(row.hour, hour - KEEP_HOURS));
						// By the conversation's own mark, which every report renews: its lines may be older than it.
						const old = (now - KEEP_LEDGERS_MS) as EpochMs;
						tx.deleteWhere(ledgers, (row) => and(eq(row.key, ""), lt(row.at, old)));
					}
					return null;
				}, ctx),
		};
	});
}

const ZERO: Counts = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };

/** What grew. A ledger that shrank (its conversation was rewound) counts nothing twice. */
function difference(now: Counts, before: Counts): Counts {
	return counts((field) => Math.max(0, now[field] - before[field]));
}

function sum(a: Counts, b: Counts): Counts {
	return counts((field) => a[field] + b[field]);
}

function counts(of: (field: keyof Counts) => number): Counts {
	return {
		input: of("input"),
		output: of("output"),
		cacheRead: of("cacheRead"),
		cacheWrite: of("cacheWrite"),
		cost: of("cost"),
	};
}

/** `provider/model` apart: a provider is a thing's id, which holds no slash; a model's name may. */
export function split(key: string): { provider: string; model: string } {
	const at = key.indexOf("/");
	return at < 0 ? { provider: "", model: key } : { provider: key.slice(0, at), model: key.slice(at + 1) };
}
