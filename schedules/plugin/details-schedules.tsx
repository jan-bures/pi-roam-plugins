// A session's schedules in its details panel: those that run in it and those its agent made, each with its next run.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import type { Schedule } from "./contract.ts";
import { LIST, SchedulesPane, type SchedulesRoute } from "./route.ts";
import styles from "./schedules.module.css";
import { useSchedules } from "./use-schedules.ts";
import { shortWords, useTexts } from "./words.ts";

export function DetailsSchedules({ session }: { readonly session: SessionId }) {
	const texts = useTexts();
	const side = useSessionSide();
	const schedules = useSchedules();
	if (side === undefined || schedules.kind !== "ready") return null;
	const rows = (schedules.rows ?? []).filter(
		({ target, madeBy }) =>
			(target.kind === "session" && target.session === session) ||
			(madeBy.kind === "agent" && madeBy.session === session),
	);
	if (rows.length === 0) return null;
	return (
		<ul className={styles.details} data-schedules-details="">
			{rows.map((schedule) => (
				<li key={schedule.id}>
					<button
						className={styles.detail}
						onClick={() => side.open(SchedulesPane, routeOf(schedule))}
						type="button"
					>
						<span>{schedule.name}</span>
						<span>{shortWords(schedule, texts)}</span>
					</button>
				</li>
			))}
		</ul>
	);
}

const routeOf = ({ id, edits }: Schedule): SchedulesRoute => (edits ? { kind: "edit", id } : LIST);
