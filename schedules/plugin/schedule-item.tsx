// One schedule in the list: what it does, when, how its last run went, and everything one can do with it.

import { Button, Heading, IconButton, Link, ProgressiveDisclosure, Switch, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ConfirmPopover,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	RefreshIcon,
	useAction,
	useLinks,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Hook, Run, Schedule } from "./contract.ts";
import { HookSheet } from "./hook-sheet.tsx";
import styles from "./schedules.module.css";
import type { Book } from "./use-schedules.ts";
import { nextWords, timeWords, useTexts, whenWords } from "./words.ts";

export function ScheduleItem({
	schedule,
	book,
	session,
	onEdit,
}: {
	readonly schedule: Schedule;
	readonly book: Book;
	/** The session whose chat this is beside. */
	readonly session: SessionId | undefined;
	readonly onEdit: () => void;
}) {
	const texts = useTexts();
	const { t } = texts;
	const action = useAction(book);
	const [hook, setHook] = useState<Hook>();
	const { id, name, when, zone, enabled, edits, runs } = schedule;
	const [last, ...earlier] = runs;
	// A finished "once" has nothing to turn on again: a new time does that.
	const over = !enabled && !schedule.stopped && when.kind === "once" && runs.length > 0;
	return (
		<li className={styles.item} data-schedule={name}>
			<div className={styles.itemHead}>
				<Heading className={styles.name} level={3} size={6}>
					{name}
				</Heading>
				<Switch.Root
					aria-label={t("active", name)}
					checked={enabled}
					disabled={action.pending || over || (!enabled && !edits)}
					onCheckedChange={(on) => void action.run((ctx) => book.enable({ id, on }, ctx))}
				>
					<Switch.Thumb />
				</Switch.Root>
			</div>
			<div className={styles.facts}>
				<Text>{whenWords(when, zone, texts)}</Text>
				<Text className={schedule.stopped ? styles.problem : undefined}>{nextWords(schedule, texts)}</Text>
				<Text className={styles.quiet}>
					<Where schedule={schedule} session={session} />
				</Text>
				{last === undefined ? (
					<Text className={styles.quiet}>{t("never")}</Text>
				) : (
					<div className={styles.last}>
						<RunLine run={last} session={session} zone={zone} />
					</div>
				)}
			</div>
			<ErrorLine text={action.error} />
			<div className={styles.acts}>
				{edits && when.kind !== "webhook" ? (
					<Button
						aria-label={t("runOf", name)}
						hierarchy="secondary"
						onClick={() => void action.run((ctx) => book.run({ id }, ctx))}
						pending={action.pending}
					>
						{t("run")}
					</Button>
				) : null}
				{edits ? (
					<Button aria-label={t("editOf", name)} hierarchy="secondary" iconStart={<EditIcon />} onClick={onEdit}>
						{t("edit")}
					</Button>
				) : null}
				{edits && when.kind === "webhook" ? (
					<ConfirmPopover
						act={t("rotate")}
						onConfirm={async (ctx) => setHook(await book.rotate({ id }, ctx))}
						text={t("rotateText")}
						title={t("rotateTitle")}
						trigger={
							<Button aria-label={t("rotateOf", name)} hierarchy="secondary" iconStart={<RefreshIcon />}>
								{t("rotate")}
							</Button>
						}
					/>
				) : null}
				<ConfirmPopover
					act={t("remove")}
					onConfirm={async (ctx) => {
						await book.remove({ id }, ctx);
					}}
					text={t("removeText")}
					title={t("removeTitle", name)}
					trigger={
						<IconButton aria-label={t("removeOf", name)} className={styles.delete} semantic="negative">
							<DeleteIcon />
						</IconButton>
					}
				/>
			</div>
			{earlier.length === 0 ? null : (
				<ProgressiveDisclosure.Root>
					<ProgressiveDisclosure.Trigger render={<Button density="compact" hierarchy="tertiary" />}>
						{t("history")}
					</ProgressiveDisclosure.Trigger>
					<ProgressiveDisclosure.Panel>
						<ul className={styles.runs}>
							{earlier.map((run) => (
								<li className={styles.last} key={run.id}>
									<RunLine run={run} session={session} zone={zone} />
								</li>
							))}
						</ul>
					</ProgressiveDisclosure.Panel>
				</ProgressiveDisclosure.Root>
			)}
			{hook === undefined ? null : <HookSheet hook={hook} onClose={() => setHook(undefined)} />}
		</li>
	);
}

/** Where it runs, and whose it is unless it is the reader's own. */
function Where({
	schedule: { target, targetName, madeBy },
	session,
}: {
	readonly schedule: Schedule;
	readonly session: SessionId | undefined;
}) {
	const { t } = useTexts();
	const here = target.kind === "session" && target.session === session;
	const where = here
		? t("inSessionHere")
		: t(target.kind === "new" ? "inPlace" : "inSession", targetName ?? t("hidden"));
	if (madeBy.kind === "person") return madeBy.you ? where : `${where} · ${t("byPerson", madeBy.name)}`;
	return `${where} · ${t("byAgent", madeBy.name ?? t("aSession"))}`;
}

function RunLine({
	run,
	zone,
	session,
}: {
	readonly run: Run;
	readonly zone: string;
	readonly session: SessionId | undefined;
}) {
	const texts = useTexts();
	const { t } = texts;
	const links = useLinks();
	const at = timeWords(run.at, zone, texts);
	const notes = [
		run.trigger === "late" && run.state !== "missed" ? t("late") : "",
		run.trigger === "hand" ? t("byHand") : "",
		t("runNote", run.note, run.detail),
	].filter((note) => note !== "");
	const bad = run.state === "failed" || run.state === "refused";
	return (
		<>
			<Text className={bad ? styles.problem : styles.quiet} data-schedule-run={run.state}>
				{[t("runLine", run.state, at), ...notes].join(" · ")}
			</Text>
			{run.session === undefined || run.session === session ? null : (
				<Link aria-label={t("openSessionOf", at)} href={links.href({ kind: "workspace", workspace: run.session })}>
					{t("openSession")}
				</Link>
			)}
		</>
	);
}
