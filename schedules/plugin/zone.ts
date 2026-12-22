// Wall clock time in an IANA time zone, on `Intl` alone (the page runs in browsers without `Temporal`).

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A minute on a wall clock. `month` is 1 to 12. */
export type Wall = {
	readonly year: number;
	readonly month: number;
	readonly day: number;
	readonly hour: number;
	readonly minute: number;
};

const formats = new Map<string, Intl.DateTimeFormat>();

function formatOf(zone: string): Intl.DateTimeFormat {
	let format = formats.get(zone);
	if (format === undefined) {
		format = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
		});
		formats.set(zone, format);
	}
	return format;
}

export function isZone(zone: string): boolean {
	try {
		formatOf(zone);
		return true;
	} catch {
		return false;
	}
}

/** What the wall clock in `zone` shows at `at`. */
export function wallAt(at: number, zone: string): Wall {
	const parts: Record<string, number> = {};
	for (const { type, value } of formatOf(zone).formatToParts(at)) parts[type] = Number(value);
	const { year, month, day, hour, minute } = parts as Wall;
	return { year, month, day, hour, minute };
}

/** `wall` as if it were UTC: for arithmetic between wall times. */
export function asUtc({ year, month, day, hour, minute }: Wall): number {
	return Date.UTC(year, month - 1, day, hour, minute);
}

function offsetAt(at: number, zone: string): number {
	return asUtc(wallAt(at, zone)) - Math.floor(at / MINUTE) * MINUTE;
}

/**
 * The instants at which the clock in `zone` shows `wall`, earliest first: one, two where the clock is set back over
 * it, none where it is set forward over it.
 */
export function instantsOf(wall: Wall, zone: string): number[] {
	const utc = asUtc(wall);
	const offsets = new Set([offsetAt(utc - 24 * HOUR, zone), offsetAt(utc + 24 * HOUR, zone)]);
	return [...offsets]
		.map((offset) => utc - offset)
		.filter((at) => asUtc(wallAt(at, zone)) === utc)
		.sort((a, b) => a - b);
}

/**
 * The one instant meant by `wall`: the first of two, and for a time the clock skips, as much later as the clock jumps
 * (02:30 becomes 03:30), so a daily run is neither doubled nor lost.
 */
export function instantOf(wall: Wall, zone: string): number {
	const [first] = instantsOf(wall, zone);
	const utc = asUtc(wall);
	return first ?? utc - offsetAt(utc - 24 * HOUR, zone);
}

/** `2026-03-04T09:00` as a wall time; undefined for anything else, also a date that doesn't exist. */
export function parseWall(text: string): Wall | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(text.trim());
	if (match === null) return undefined;
	const [year, month, day, hour, minute] = match.slice(1).map(Number) as [number, number, number, number, number];
	const wall = { year, month, day, hour, minute };
	return formatWall(wallOfUtc(asUtc(wall))) === formatWall(wall) ? wall : undefined;
}

/** `wall` as `2026-03-04T09:00`, what a date and time field takes. */
export function formatWall({ year, month, day, hour, minute }: Wall): string {
	const two = (value: number) => String(value).padStart(2, "0");
	return `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}`;
}

/** The wall time `asUtc` made `utc` of. */
export function wallOfUtc(utc: number): Wall {
	const date = new Date(utc);
	return {
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		hour: date.getUTCHours(),
		minute: date.getUTCMinutes(),
	};
}
