// The Schedules screen: the list, and the form for a new schedule or one being edited. The same in the coding app's
// main area (the page's view) and as a tab beside a chat, where the session is known.

import { Button, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AddIcon, ErrorLine, type ThingViewProps, useMessages, type ViewRoute } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { SchedulesPageKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { LIST, type SchedulesRoute } from "./route.ts";
import { ScheduleForm } from "./schedule-form.tsx";
import { ScheduleItem } from "./schedule-item.tsx";
import styles from "./schedules.module.css";
import { useSchedules } from "./use-schedules.ts";

export function SchedulesView({ route }: ThingViewProps<typeof SchedulesPageKind, readonly [], SchedulesRoute>) {
	return <Screen route={route} />;
}

export function SchedulesPaneView({ route, session }: SidePartProps<SchedulesRoute>) {
	return <Screen route={route} session={session} />;
}

function Screen({
	route,
	session,
}: {
	readonly route: ViewRoute<SchedulesRoute>;
	readonly session?: SessionId | undefined;
}) {
	return (
		<div
			className={session === undefined ? styles.page : `${styles.page} ${styles.pane}`}
			data-schedules-screen={route.value.kind}
		>
			<Shown route={route} session={session} />
		</div>
	);
}

function Shown({
	route,
	session,
}: {
	readonly route: ViewRoute<SchedulesRoute>;
	readonly session: SessionId | undefined;
}) {
	const { t } = useMessages(messages);
	const schedules = useSchedules();
	const { value } = route;
	if (schedules.kind === "failed") return <ErrorLine text={schedules.error ?? t("notAvailable")} />;
	if (schedules.kind === "loading") return <Text className={styles.quiet}>{t("loading")}</Text>;
	const { book, rows, error } = schedules;
	const toList = () => route.go(LIST);
	if (value.kind === "new") return <ScheduleForm book={book} onDone={toList} session={session} />;
	if (rows === undefined)
		return error === undefined ? <Text className={styles.quiet}>{t("loading")}</Text> : <ErrorLine text={error} />;
	if (value.kind === "edit") {
		const schedule = rows.find(({ id, edits }) => id === value.id && edits);
		if (schedule === undefined)
			return (
				<>
					<Text>{t("gone")}</Text>
					<Button className={styles.start} hierarchy="secondary" onClick={toList}>
						{t("back")}
					</Button>
				</>
			);
		// Keyed: what is typed stays while runs come and go, and another schedule starts a form of its own.
		return <ScheduleForm book={book} key={schedule.id} onDone={toList} schedule={schedule} session={session} />;
	}
	return (
		<>
			<div className={styles.head}>
				<Text className={styles.quiet}>{rows.length === 0 ? t("emptyText") : t("intro")}</Text>
				<Button
					data-schedules-new=""
					hierarchy={rows.length === 0 ? "primary" : "secondary"}
					iconStart={<AddIcon />}
					onClick={() => route.go({ kind: "new" })}
				>
					{t("new")}
				</Button>
			</div>
			<ErrorLine text={error} />
			{rows.length === 0 ? (
				<Text>{t("empty")}</Text>
			) : (
				<ul className={styles.list}>
					{rows.map((schedule) => (
						<ScheduleItem
							book={book}
							key={schedule.id}
							onEdit={() => route.go({ kind: "edit", id: schedule.id })}
							schedule={schedule}
							session={session}
						/>
					))}
				</ul>
			)}
		</>
	);
}
