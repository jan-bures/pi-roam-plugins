// The form for a new schedule or one being edited: one draft, saved whole.

import { Button, Field, Form, Heading, Input, Text, TextArea } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, ErrorLine, RowList, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Hook, Schedule, Target } from "./contract.ts";
import { HookSheet } from "./hook-sheet.tsx";
import styles from "./schedules.module.css";
import { TargetRows } from "./target-picker.tsx";
import type { Book } from "./use-schedules.ts";
import { MIN_MINUTES, MIN_MINUTES_AGENT, nextRun, whenProblem } from "./when.ts";
import { draftOf, type WhenDraft, WhenRows, whenOf } from "./when-rows.tsx";
import { timeWords, useTexts } from "./words.ts";

export function ScheduleForm({
	book,
	schedule,
	session,
	onDone,
}: {
	readonly book: Book;
	/** The one being edited, as it was when the form opened. */
	readonly schedule?: Schedule;
	/** The session whose chat this is beside: what a new schedule starts with. */
	readonly session: SessionId | undefined;
	readonly onDone: () => void;
}) {
	const texts = useTexts();
	const { t } = texts;
	const action = useAction(book);
	const first: Target | undefined =
		schedule?.target ?? (session === undefined ? undefined : { kind: "session", session });
	const [name, setName] = useState(schedule?.name ?? "");
	const [prompt, setPrompt] = useState(schedule?.prompt ?? "");
	const [when, setWhen] = useState<WhenDraft>(() => draftOf(schedule?.when, schedule?.zone));
	const [kind, setKind] = useState<Target["kind"]>(first?.kind ?? "new");
	const [target, setTarget] = useState<Target | undefined>(first);
	const [hook, setHook] = useState<Hook>();
	const [asked, setAsked] = useState(false);

	const parsed = whenOf(when);
	const now = Date.now();
	const least = schedule?.madeBy.kind === "agent" ? MIN_MINUTES_AGENT : MIN_MINUTES;
	// A "once" that ran keeps its past time while something else is changed: the server knows it is the same.
	const same = JSON.stringify(parsed) === JSON.stringify(schedule?.when) && when.zone === schedule?.zone;
	const problem = same ? undefined : parsed === undefined ? "time" : whenProblem(parsed, when.zone, now, least);
	const next = parsed === undefined || problem !== undefined ? undefined : nextRun(parsed, when.zone, now, now);
	const chosen = target?.kind === kind ? target : undefined;
	const missing = name.trim() === "" || prompt.trim() === "" || chosen === undefined;
	const trouble =
		problem !== undefined ? t("whenProblem", problem, least) : asked && missing ? t("missing") : action.error;

	const save = async () => {
		setAsked(true);
		if (missing || problem !== undefined || parsed === undefined) return;
		const draft = { name: name.trim(), prompt, when: parsed, zone: when.zone, target: chosen };
		const saved = await action.run((ctx) =>
			book.save({ draft, ...(schedule === undefined ? {} : { id: schedule.id }) }, ctx),
		);
		if (saved.kind !== "done") return;
		// The address is shown once, here: leaving waits until it was read.
		if (saved.value.hook === undefined) onDone();
		else setHook(saved.value.hook);
	};
	return (
		<Form className={styles.form} data-schedule-form="" onFormSubmit={() => void save()}>
			<Button
				className={styles.start}
				density="compact"
				hierarchy="tertiary"
				iconStart={<ArrowBackIcon />}
				onClick={onDone}
			>
				{t("back")}
			</Button>
			<Heading className={styles.title} level={2} size={6}>
				{schedule === undefined ? t("new") : t("editOf", schedule.name)}
			</Heading>
			<Field.Root>
				<Field.Label>{t("name")}</Field.Label>
				<Input
					autoComplete="off"
					maxLength={80}
					onChange={(event) => setName(event.currentTarget.value)}
					placeholder={t("namePlaceholder")}
					value={name}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("prompt")}</Field.Label>
				<TextArea
					maxLength={20_000}
					onValueChange={setPrompt}
					placeholder={t("promptPlaceholder")}
					rows={5}
					value={prompt}
				/>
			</Field.Root>
			<RowList>
				<WhenRows draft={when} onChange={(change) => setWhen((before) => ({ ...before, ...change }))} />
			</RowList>
			<RowList>
				<TargetRows here={session} kind={kind} onKind={setKind} onTarget={setTarget} target={chosen} />
			</RowList>
			{next === undefined ? null : (
				<Text className={styles.quiet} data-schedule-preview="">
					{t("nextPreview", timeWords(next, when.zone, texts))}
				</Text>
			)}
			<ErrorLine text={trouble} />
			<div className={styles.formActs}>
				<Button hierarchy="secondary" onClick={onDone}>
					{t("cancel")}
				</Button>
				<Button pending={action.pending} type="submit">
					{t(schedule === undefined ? "make" : "save")}
				</Button>
			</div>
			{hook === undefined ? null : <HookSheet hook={hook} onClose={onDone} />}
		</Form>
	);
}
