import { Button, Heading, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ConfirmPopover,
	ErrorLine,
	type PlainAccess,
	useAction,
	useHeld,
	useMe,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { EventBook, type Subscription } from "./contract.ts";
import styles from "./events.module.css";
import { messages } from "./messages.ts";
import { GlobalSources } from "./source-forms.tsx";

const REVISION = ["revision"] as const;
type Book = PlainAccess<typeof EventBook>;

export function useSubscriptions(session: SessionId) {
	const { t } = useMessages(messages);
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const hold = useHeld(EventBook, owner ? {} : undefined, REVISION);
	const book = hold.kind === "ready" ? hold.held.plain : undefined;
	const revision = hold.kind === "ready" ? hold.held.data.revision : undefined;
	const read = useAction(book);
	const [rows, setRows] = useState<readonly Subscription[]>();
	const load = useEffectEvent((current: Book) => read.overlap((ctx) => current.list({}, ctx)));
	// biome-ignore lint/correctness/useExhaustiveDependencies: revision invalidates the list, including delivery counts.
	useEffect(() => {
		if (book === undefined) return;
		let live = true;
		void load(book).then((result) => {
			if (live && result.kind === "done") setRows(result.value);
		});
		return () => {
			live = false;
		};
	}, [book, revision]);
	const error = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? t("unavailable") : read.error;
	return { owner, book, rows: rows?.filter((row) => row.session === session), error };
}

export function EventsPane({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const { owner, book, rows, error } = useSubscriptions(session);
	if (!owner) return <Text>{t("owner")}</Text>;
	return (
		<div className={styles.page} data-mcp-events="">
			<Heading level={2} size={6}>
				{t("subscriptions")}
			</Heading>
			<ErrorLine text={error} />
			{rows === undefined || !book ? (
				error === undefined ? (
					<Text className={styles.quiet}>{t("loading")}</Text>
				) : null
			) : rows.length === 0 ? (
				<Text className={styles.quiet}>{t("empty")}</Text>
			) : (
				<ul className={styles.list}>
					{rows.map((row) => (
						<EventRow key={row.id} book={book} row={row} />
					))}
				</ul>
			)}
			<Heading level={2} size={6}>
				{t("sources")}
			</Heading>
			<GlobalSources />
		</div>
	);
}

function EventRow({ row, book }: { row: Subscription; book: Book }) {
	const { t } = useMessages(messages);
	const { id, name, label, status, delivered, lastAt, note, gap, once, prompt } = row;
	return (
		<li className={styles.item}>
			<Heading level={3} size={6}>
				{name}
			</Heading>
			<Text>
				{label} · {t("state", status)} · {t(once ? "once" : "repeat")}
			</Text>
			<Text className={styles.quiet}>
				{lastAt ? t("delivered", delivered, new Date(lastAt).toLocaleString()) : t("never")}
			</Text>
			{note ? <Text className={styles.quiet}>{note}</Text> : null}
			{gap ? <Text className={styles.problem}>{t("gap")}</Text> : null}
			<details>
				<summary>{t("details")}</summary>
				<p>{prompt}</p>
				<pre>{JSON.stringify(row.arguments, null, 2)}</pre>
			</details>
			<ConfirmPopover
				act={t("remove")}
				title={t("removeTitle", name)}
				text={t("removeNote")}
				trigger={
					<Button hierarchy="secondary" aria-label={t("removeName", name)}>
						{t("remove")}
					</Button>
				}
				onConfirm={async (ctx) => {
					await book.remove({ id }, ctx);
				}}
			/>
		</li>
	);
}
