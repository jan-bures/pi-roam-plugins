// A schedule's times in the reader's words.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Schedule, When } from "./contract.ts";
import { messages } from "./messages.ts";

/** The plugin's texts, and the reader's language for the dates in them. */
export const useTexts = () => useMessages(messages);
type Texts = ReturnType<typeof useTexts>;

/** The browser's zone: what a new schedule starts with. */
export const hereZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** `at` on the clock of `zone`, which is named where it isn't the reader's own. */
export function timeWords(at: number, zone: string, { locale }: Pick<Texts, "locale">): string {
	const thisYear = new Date(at).getFullYear() === new Date().getFullYear();
	const text = new Intl.DateTimeFormat(locale, {
		timeZone: zone,
		weekday: "short",
		day: "numeric",
		month: "short",
		...(thisYear ? {} : { year: "numeric" }),
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(at);
	return zone === hereZone() ? text : `${text} (${zone})`;
}

/** The weekdays by number, Sunday 0. */
export function dayName(day: number, style: "short" | "long", { locale }: Pick<Texts, "locale">): string {
	// 4 January 1970 was a Sunday.
	return new Intl.DateTimeFormat(locale, {
		weekday: style,
		timeZone: "UTC",
	}).format(Date.UTC(1970, 0, 4 + day));
}

/** Monday first. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function whenWords(when: When, zone: string, texts: Texts): string {
	const { t } = texts;
	const inZone = (text: string) => (zone === hereZone() ? text : `${text} (${zone})`);
	switch (when.kind) {
		case "once":
			return t("once", timeWords(when.at, zone, texts));
		case "every":
			return when.minutes % 1440 === 0
				? t("everyDays", when.minutes / 1440)
				: when.minutes % 60 === 0
					? t("everyHours", when.minutes / 60)
					: t("everyMinutes", when.minutes);
		case "cron":
			return inZone(t("cronOf", when.expression));
		case "webhook":
			return t(when.signed ? "onSignedWebhook" : "onWebhook");
		case "weekly": {
			const days = WEEK.filter((day) => when.days.includes(day));
			if (days.length === 7) return inZone(t("daily", when.time));
			if (days.join() === "1,2,3,4,5") return inZone(t("weekdays", when.time));
			return inZone(t("weekly", days.map((day) => dayName(day, "short", texts)).join(", "), when.time));
		}
	}
}

/** What comes next for `schedule`. */
export function nextWords({ when, zone, enabled, stopped, next }: Schedule, texts: Texts): string {
	const { t } = texts;
	if (stopped) return t("stopped");
	if (!enabled) return t(when.kind === "once" ? "finished" : "paused");
	if (when.kind === "webhook") return t("waitsForHook");
	return next === undefined ? t("finished") : t("next", timeWords(next, zone, texts));
}

/** The next run in a few words: "tomorrow 09:00", "paused". The reader's own clock: it is a glance, not the record. */
export function shortWords({ when, enabled, stopped, next }: Schedule, { t, locale }: Texts): string {
	if (stopped) return t("short", "refused");
	if (!enabled) return t("short", when.kind === "once" ? "done" : "paused");
	if (next === undefined) return t("short", when.kind === "webhook" ? "webhook" : "done");
	const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(next);
	const days = Math.round((new Date(next).setHours(12, 0, 0, 0) - new Date().setHours(12, 0, 0, 0)) / 86_400_000);
	if (days === 0) return t("today", time);
	if (days === 1) return t("tomorrow", time);
	const day = days < 7 ? ({ weekday: "short" } as const) : ({ day: "numeric", month: "short" } as const);
	return `${new Intl.DateTimeFormat(locale, day).format(next)} ${time}`;
}
