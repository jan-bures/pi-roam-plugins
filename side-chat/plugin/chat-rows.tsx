// The session's side chats as rows, newest first, a few with the rest folded: the start page's and the details card's.

import { Button } from "@earendil-works/elanor-react";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import type { SideChat } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./side-chat.module.css";

const FEW = 4;

export function ChatRows(props: {
	readonly chats: readonly SideChat[];
	readonly onOpen: (conversation: ConversationKey) => void;
}) {
	const { t } = useMessages(messages);
	const { chats, onOpen } = props;
	const [all, setAll] = useState(false);
	return (
		<>
			<ul className={styles.rows} data-side-chat-rows="">
				{(all ? chats : chats.slice(0, FEW)).map(({ conversation, title, at }) => (
					<li key={conversation}>
						<button className={styles.row} onClick={() => onOpen(conversation)} type="button">
							<span className={styles.name}>{title === "" ? t("title") : title}</span>
							<TimeAgo at={at} className={styles.when} />
						</button>
					</li>
				))}
			</ul>
			{chats.length <= FEW ? null : (
				<Button
					aria-expanded={all}
					className={styles.fold}
					density="compact"
					hierarchy="tertiary"
					onClick={() => setAll(!all)}
				>
					{t(all ? "showLess" : "showAll")}
				</Button>
			)}
		</>
	);
}
