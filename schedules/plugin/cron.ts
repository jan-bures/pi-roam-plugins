// The five fields of cron: minute, hour, day of month, month, day of week. Lists, ranges, steps and English names.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** A parsed expression: the values each field allows. */
export type Cron = {
	readonly minutes: readonly number[];
	readonly hours: readonly number[];
	/** `*` in the hour field: "every hour", which counts real hours when the clock changes. */
	readonly everyHour: boolean;
	matchesDay(day: number, month: number, weekday: number): boolean;
};

/** `text` parsed; undefined when it is no expression of five fields. */
export function parseCron(text: string): Cron | undefined {
	const fields = text.trim().toLowerCase().split(/\s+/);
	if (fields.length !== 5) return undefined;
	const [minute, hour, dayOfMonth, month, dayOfWeek] = fields as [string, string, string, string, string];
	const minutes = field(minute, 0, 59);
	const hours = field(hour, 0, 23);
	const days = field(dayOfMonth, 1, 31);
	const months = field(month, 1, 12, MONTHS, 1);
	// 7 is Sunday too.
	const weekdays = field(dayOfWeek, 0, 7, DAYS)?.map((day) => day % 7);
	if (!minutes || !hours || !days || !months || !weekdays) return undefined;
	const anyDay = dayOfMonth.startsWith("*");
	const anyWeekday = dayOfWeek.startsWith("*");
	return {
		minutes,
		hours,
		everyHour: hour === "*",
		matchesDay: (day, inMonth, weekday) => {
			if (!months.includes(inMonth)) return false;
			const byDay = days.includes(day);
			const byWeekday = weekdays.includes(weekday);
			// Cron's own rule: with both days restricted, either one is enough.
			return anyDay || anyWeekday ? byDay && byWeekday : byDay || byWeekday;
		},
	};
}

function field(text: string, min: number, max: number, names: readonly string[] = [], first = 0): number[] | undefined {
	const numberOf = (word: string): number | undefined => {
		const named = names.indexOf(word);
		if (named >= 0) return named + first;
		if (!/^\d{1,2}$/.test(word)) return undefined;
		const value = Number(word);
		return value >= min && value <= max ? value : undefined;
	};
	const values = new Set<number>();
	for (const part of text.split(",")) {
		const [range, stepText, ...rest] = part.split("/");
		if (range === undefined || rest.length > 0) return undefined;
		const step = stepText === undefined ? 1 : /^\d{1,2}$/.test(stepText) ? Number(stepText) : 0;
		if (step === 0) return undefined;
		let from: number | undefined;
		let to: number | undefined;
		if (range === "*") [from, to] = [min, max];
		else {
			const [low, high, ...more] = range.split("-");
			if (more.length > 0) return undefined;
			from = numberOf(low!);
			to = high === undefined ? (stepText === undefined ? from : max) : numberOf(high);
		}
		if (from === undefined || to === undefined || from > to) return undefined;
		for (let value = from; value <= to; value += step) values.add(value);
	}
	return [...values].sort((a, b) => a - b);
}
