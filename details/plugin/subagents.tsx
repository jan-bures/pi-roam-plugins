// The session's subagents, from the lists Pi's own bar above the composer reads: those working now, what each does and
// for how long; every other one, the archived ones too, folded under Previous. A press opens one in Pi's subagent view.

import { Collapsible } from "@earendil-works/elanor-react";
import { NO_TIME, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { ChevronRightIcon, SmartToyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionMark, TimeAgo, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useOpenConversation, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useRef } from "react";
import styles from "./details.module.css";
import { messages } from "./messages.ts";

/** `settings` holds a named row per subagent, archived or not: how many are archived without reading their list. */
const READ = ["subagents", "settings"] as const;
const ARCHIVED = ["archivedSubagents"] as const;

export function SubagentRows({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const agent = useSessionAgent(session, READ);
	if (agent.kind !== "ready") return null;
	const { subagents, settings } = agent.held.data;
	const known = settings.rows.filter((row) => row.name !== undefined).length;
	if (Math.max(known, subagents.rows.length) === 0) return null;
	const newest = subagents.rows.toSorted((a, b) => b.lastActivityAt - a.lastActivityAt);
	const working = newest.filter(isWorking);
	const rest = newest.filter((row) => !isWorking(row));
	const failed = rest.filter((row) => row.run.kind === "failed").length;
	const previous = Math.max(known, subagents.rows.length) - working.length;
	return (
		<>
			{working.map((row) => (
				<Row key={row.conversation} lead={<WorkingMark working />} row={row}>
					<Doing row={row} />
				</Row>
			))}
			{previous === 0 ? null : (
				<Collapsible.Root>
					<Collapsible.Trigger className={styles.row} data-details-previous="">
						<SmartToyIcon aria-hidden className={styles.icon} />
						<span className={styles.cut}>
							{t("previous")} <span className={styles.quiet}>{previous}</span>
						</span>
						<span className={styles.end}>
							{failed === 0 ? null : <span className={styles.minus}>{t("failed", failed)}</span>}
							<ChevronRightIcon aria-hidden className={styles.chevron} />
						</span>
					</Collapsible.Trigger>
					{/* Its content, and so the archived ones' list, is read only while open. */}
					<Collapsible.Panel>
						{rest.map((row) => (
							<Row key={row.conversation} lead={<Lead row={row} />} row={row}>
								<TimeAgo at={row.lastActivityAt} />
							</Row>
						))}
						{known > subagents.rows.length ? <ArchivedRows session={session} /> : null}
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
		</>
	);
}

function ArchivedRows({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const agent = useSessionAgent(session, ARCHIVED);
	if (agent.kind !== "ready") return null;
	return agent.held.data.archivedSubagents.rows.map((row) => (
		<Row key={row.conversation} lead={null} quiet row={row}>
			{t("archived")}
		</Row>
	));
}

function Row({
	row,
	lead,
	quiet,
	children,
}: {
	readonly row: SubagentRow;
	readonly lead: ReactNode;
	readonly quiet?: boolean;
	readonly children: ReactNode;
}) {
	const open = useOpenConversation();
	return (
		<button
			className={styles.row}
			data-details-subagent={row.name}
			disabled={open === undefined}
			onClick={() => open?.(row.conversation)}
			title={row.run.kind === "failed" ? row.run.reason : row.name}
			type="button"
		>
			<span className={styles.lead}>{lead}</span>
			<span className={quiet ? `${styles.cut} ${styles.quiet}` : styles.cut}>{row.name}</span>
			<span className={styles.end}>{children}</span>
		</button>
	);
}

/** A failed run's mark, named by its reason; nothing for one that ended well. */
function Lead({ row }: { readonly row: SubagentRow }) {
	return row.run.kind === "failed" ? <SessionMark reason={row.run.reason} status="failed" /> : null;
}

/** As Pi's own list groups them: busy, or not heard of yet (its first run is starting). */
function isWorking({ run, lastActivityAt }: ConversationInfo): boolean {
	return run.kind === "busy" || (run.kind === "idle" && lastActivityAt === NO_TIME);
}

function Doing({ row: { run } }: { readonly row: ConversationInfo }) {
	const { t } = useMessages(messages);
	const work = run.kind === "busy" ? run.work : undefined;
	if (work === undefined) return t("starting");
	const { step } = work;
	return (
		<>
			<span className={styles.doing}>
				{step.kind === "tools" ? toolWords(step.names, t("working")) : t(step.kind)}
			</span>
			<Elapsed from={work.startedAt} />
		</>
	);
}

/** The tools at work by their last names (`pi__files__read`: read), each once. */
function toolWords(names: readonly string[], none: string): string {
	return [...new Set(names.map((name) => name.split("__").at(-1)!))].join(", ") || none;
}

/** The time since `from`, written into its element each second: a tick renders nothing. Not read out as it changes. */
function Elapsed({ from }: { readonly from: number }) {
	const { t } = useMessages(messages);
	const element = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const write = () => {
			const seconds = Math.max(0, Math.floor((Date.now() - from) / 1000));
			if (element.current !== null) element.current.textContent = t("elapsed", seconds);
		};
		write();
		const timer = setInterval(write, 1000);
		return () => clearInterval(timer);
	}, [from, t]);
	return <span aria-hidden data-details-elapsed="" ref={element} />;
}
