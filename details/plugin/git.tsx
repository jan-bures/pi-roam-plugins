// The repository the main conversation works in: its branch and uncommitted changes, from Pi's own review (`Vcs`, what
// the Changes pane reads), and how far the branch is from its upstream (`BranchTracking`). Read as the details open, when
// a run of the session ends and when the person comes back to the window; nothing on a timer, nothing while closed.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { ChangedFiles } from "@earendil-works/pi-roam/v1/vcs";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { CallSplitIcon, DraftIcon, ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { BranchTracking, type Tracking } from "./contract.ts";
import styles from "./details.module.css";
import { messages } from "./messages.ts";

const NO_READ = [] as const;
const CONVERSATIONS = ["conversations"] as const;

/** Coming back to the window reads again only past this: switching windows back and forth costs nothing. */
const FOCUS_MS = 5_000;

export function GitRows(props: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const where = useConversationLocation(props.session, props.conversation);
	if (where.kind !== "ready" || where.chosen === null) return null;
	const at = where.chosen;
	// Keyed by the place: one repository's figures never show for another.
	return <Repository at={at} key={`${at.machine}\n${at.folder}`} session={props.session} />;
}

/** The uncommitted changes in numbers; `more`: Pi's review left some out. */
type Changes = {
	readonly files: number;
	readonly more: boolean;
	readonly additions: number;
	readonly deletions: number;
};

type Read =
	| { readonly kind: "none" }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "repository";
			readonly branch: string;
			readonly changes: Changes | undefined;
			readonly tracking: Tracking;
	  };

function Repository({ session, at }: { readonly session: SessionId; readonly at: Location }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const read = useRepository(session, at);
	if (read === undefined || read.kind === "none") return null;
	if (read.kind === "failed") return <ErrorLine text={read.error} />;
	const { branch, changes, tracking } = read;
	const content = (
		<>
			<DraftIcon aria-hidden className={styles.icon} />
			{changes === undefined ? (
				<span className={styles.quiet}>{t("noChanges")}</span>
			) : (
				<>
					<span className={styles.cut}>
						{t("changes")} <span className={styles.quiet}>{t("files", changes.files, changes.more)}</span>
					</span>
					<span className={styles.end}>
						<span className={styles.plus}>+{changes.additions}</span>
						<span className={styles.minus}>−{changes.deletions}</span>
					</span>
				</>
			)}
		</>
	);
	return (
		<>
			<div className={styles.row}>
				<CallSplitIcon aria-hidden className={styles.icon} />
				<span className={styles.cut} data-details-branch="" title={branch}>
					{branch === "" ? t("noBranch") : branch}
				</span>
				{tracking === null ? null : (
					<span className={styles.end}>
						{tracking.ahead === 0 ? null : (
							<span aria-label={t("ahead", tracking.ahead)} role="img" title={t("ahead", tracking.ahead)}>
								↑{tracking.ahead}
							</span>
						)}
						{tracking.behind === 0 ? null : (
							<span aria-label={t("behind", tracking.behind)} role="img" title={t("behind", tracking.behind)}>
								↓{tracking.behind}
							</span>
						)}
					</span>
				)}
			</div>
			{side === undefined ? (
				<div className={styles.row}>{content}</div>
			) : (
				<button
					className={styles.row}
					data-details-changes=""
					onClick={() => side.open(ChangesPaneToken)}
					title={t("openChanges")}
					type="button"
				>
					{content}
				</button>
			)}
		</>
	);
}

/** What git says at `at`, read as this mounts and at each `useMoments`; the last answer stays while the next is read. */
function useRepository(session: SessionId, at: Location): Read | undefined {
	const vcs = useHeld(Vcs, { session }, NO_READ);
	const upstream = useHeld(BranchTracking, { session }, NO_READ);
	const review = vcs.kind === "ready" ? vcs.held.plain : undefined;
	const tracker = upstream.kind === "ready" ? upstream.held.plain : undefined;
	const { overlap } = useAction();
	const [read, setRead] = useState<Read>();
	const latest = useRef(0);
	const ask = useEffectEvent(async () => {
		if (review === undefined) return;
		latest.current += 1;
		const turn = latest.current;
		// Beside the review, not before it: a branch without an upstream, or no answer, only leaves the arrows out.
		const tracked = tracker === undefined ? undefined : overlap((ctx) => tracker.read({ at }, ctx));
		const result = await overlap(async (ctx) => {
			const found = await review.stack({ at }, ctx);
			if (found.kind === "none") return found;
			const [newest] = found.stack.revisions;
			// The working copy leads the stack only while something is uncommitted.
			const working = newest?.kind === "working" ? newest.revision : undefined;
			const files =
				working === undefined ? undefined : await review.files({ at, range: { from: working, to: working } }, ctx);
			return { kind: "repository", branch: found.stack.branch, changes: files && changesOf(files) } as const;
		});
		const answer = await tracked;
		if (turn !== latest.current) return;
		if (result.kind === "failed") setRead({ kind: "failed", error: result.error });
		else if (result.kind === "done") {
			const value = result.value;
			const tracking = answer?.kind === "done" ? answer.value : null;
			setRead(value.kind === "none" ? value : { ...value, tracking });
		}
	});
	const moment = useMoments(session);
	const ready = review !== undefined;
	const tracks = tracker !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a moment and an object coming in ask again; `ask` reads them.
	useEffect(() => {
		void ask();
		return () => {
			latest.current += 1;
		};
	}, [moment, ready, tracks]);
	return read;
}

/** The changed files summed as the Changes pane counts them, a new folder's files each as one. */
function changesOf({ files, folders, cut }: ChangedFiles): Changes {
	let additions = 0;
	let deletions = 0;
	for (const file of files) {
		additions += file.additions;
		deletions += file.deletions;
	}
	const inFolders = folders.reduce((sum, folder) => sum + folder.files, 0);
	return { files: files.length + inFolders, more: cut, additions, deletions };
}

/** Counts the moments worth reading the repository again: a run of the session ended, the person came back. */
function useMoments(session: SessionId): number {
	const agent = useSessionAgent(session, CONVERSATIONS);
	const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
	const busy = rows?.filter((row) => row.run.kind === "busy").length ?? 0;
	const [moments, setMoments] = useState(0);
	const was = useRef(busy);
	useEffect(() => {
		if (busy < was.current) setMoments((count) => count + 1);
		was.current = busy;
	}, [busy]);
	useEffect(() => {
		let last = Date.now();
		const back = () => {
			if (document.visibilityState !== "visible" || Date.now() - last < FOCUS_MS) return;
			last = Date.now();
			setMoments((count) => count + 1);
		};
		window.addEventListener("focus", back);
		document.addEventListener("visibilitychange", back);
		return () => {
			window.removeEventListener("focus", back);
			document.removeEventListener("visibilitychange", back);
		};
	}, []);
	return moments;
}
