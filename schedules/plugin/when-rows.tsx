// When a schedule runs, as rows of a form. What is typed stays as typed until it is a time.

import { Input } from "@earendil-works/elanor-react";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { CheckRow, InputRow, PickRow, RowNote, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import type { When } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./schedules.module.css";
import { dayName, hereZone, useTexts, WEEK } from "./words.ts";
import { formatWall, instantOf, isZone, parseWall, wallAt } from "./zone.ts";

const UNITS = { minutes: 1, hours: 60, days: 1440 } as const;

export type WhenDraft = {
	readonly kind: When["kind"];
	readonly at: string;
	readonly count: string;
	readonly unit: keyof typeof UNITS;
	readonly time: string;
	readonly days: readonly number[];
	readonly cron: string;
	readonly signed: boolean;
	readonly zone: string;
};

export function draftOf(when: When | undefined, zone = hereZone()): WhenDraft {
	const tomorrow = { ...wallAt(Date.now() + 86_400_000, zone), hour: 9, minute: 0 };
	const minutes = when?.kind === "every" ? when.minutes : 60;
	const unit = minutes % 1440 === 0 ? "days" : minutes % 60 === 0 ? "hours" : "minutes";
	return {
		kind: when?.kind ?? "weekly",
		at: formatWall(when?.kind === "once" ? wallAt(when.at, zone) : tomorrow),
		count: String(minutes / UNITS[unit]),
		unit,
		time: when?.kind === "weekly" ? when.time : "09:00",
		days: when?.kind === "weekly" ? when.days : [1, 2, 3, 4, 5],
		cron: when?.kind === "cron" ? when.expression : "0 9 * * 1-5",
		signed: when?.kind === "webhook" ? when.signed : true,
		zone,
	};
}

/** `draft` as a schedule keeps it; undefined while a field holds nothing usable. */
export function whenOf(draft: WhenDraft): When | undefined {
	switch (draft.kind) {
		case "once": {
			const wall = parseWall(draft.at.slice(0, 16));
			return wall === undefined || !isZone(draft.zone)
				? undefined
				: { kind: "once", at: instantOf(wall, draft.zone) as EpochMs };
		}
		case "every": {
			const count = Number(draft.count);
			const minutes = count * UNITS[draft.unit];
			return Number.isInteger(count) && minutes >= 1 && minutes <= 525_600 ? { kind: "every", minutes } : undefined;
		}
		case "weekly":
			return { kind: "weekly", time: draft.time.slice(0, 5), days: [...draft.days].sort() };
		case "cron":
			return { kind: "cron", expression: draft.cron.trim() };
		case "webhook":
			return { kind: "webhook", signed: draft.signed };
	}
}

export function WhenRows({
	draft,
	onChange,
}: {
	readonly draft: WhenDraft;
	readonly onChange: (change: Partial<WhenDraft>) => void;
}) {
	const { t } = useMessages(messages);
	const zones = useId();
	const { kind } = draft;
	return (
		<>
			<PickRow
				data={{ "data-schedule-when": kind }}
				label={t("when")}
				onPick={(picked) => onChange({ kind: picked })}
				options={[
					{ value: "weekly", label: t("kindWeekly") },
					{ value: "every", label: t("kindEvery") },
					{ value: "once", label: t("kindOnce") },
					{ value: "webhook", label: t("kindWebhook") },
					{ value: "cron", label: t("kindCron") },
				]}
				value={kind}
			/>
			{kind === "once" ? (
				<ValueRow
					control={
						<input
							aria-label={t("dateTime")}
							className={styles.native}
							onChange={(event) => onChange({ at: event.currentTarget.value })}
							type="datetime-local"
							value={draft.at}
						/>
					}
					label={t("dateTime")}
				/>
			) : null}
			{kind === "every" ? (
				<>
					<ValueRow
						control={
							<Input
								aria-label={t("count")}
								className={styles.count}
								inputMode="numeric"
								onChange={(event) => onChange({ count: event.currentTarget.value })}
								value={draft.count}
							/>
						}
						label={t("count")}
					/>
					<PickRow
						label={t("unit")}
						onPick={(unit) => onChange({ unit })}
						options={[
							{ value: "minutes", label: t("minutes") },
							{ value: "hours", label: t("hours") },
							{ value: "days", label: t("days") },
						]}
						value={draft.unit}
					/>
				</>
			) : null}
			{kind === "weekly" ? (
				<>
					<ValueRow
						control={
							<input
								aria-label={t("time")}
								className={styles.native}
								onChange={(event) => onChange({ time: event.currentTarget.value })}
								type="time"
								value={draft.time}
							/>
						}
						label={t("time")}
					/>
					<li className={styles.daysRow}>
						<Days days={draft.days} onChange={(days) => onChange({ days })} />
					</li>
				</>
			) : null}
			{kind === "cron" ? (
				<InputRow
					description={t("cronHelp")}
					label={t("cronLine")}
					onChange={(cron) => onChange({ cron })}
					value={draft.cron}
				/>
			) : null}
			{kind === "webhook" ? (
				<>
					<CheckRow
						checked={draft.signed}
						description={t("signedHelp")}
						label={t("signed")}
						onChange={(signed) => onChange({ signed })}
					/>
					<li>
						<RowNote>{t("hookReach")}</RowNote>
					</li>
				</>
			) : (
				<ValueRow
					control={
						<>
							<Input
								aria-label={t("zone")}
								autoComplete="off"
								className={styles.zone}
								list={zones}
								onChange={(event) => onChange({ zone: event.currentTarget.value.trim() })}
								spellCheck={false}
								value={draft.zone}
							/>
							<datalist id={zones}>
								{Intl.supportedValuesOf("timeZone").map((zone) => (
									<option key={zone} value={zone} />
								))}
							</datalist>
						</>
					}
					label={t("zone")}
				/>
			)}
		</>
	);
}

function Days({ days, onChange }: { readonly days: readonly number[]; readonly onChange: (days: number[]) => void }) {
	const texts = useTexts();
	const { t } = texts;
	return (
		<fieldset className={styles.days}>
			<legend className={styles.legend}>{t("onDays")}</legend>
			{WEEK.map((day) => (
				<label className={styles.day} key={day}>
					<input
						aria-label={dayName(day, "long", texts)}
						checked={days.includes(day)}
						onChange={(event) =>
							onChange(event.currentTarget.checked ? [...days, day] : days.filter((one) => one !== day))
						}
						type="checkbox"
					/>
					<span aria-hidden>{dayName(day, "short", texts)}</span>
				</label>
			))}
		</fieldset>
	);
}
