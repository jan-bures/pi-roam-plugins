// The side chats in the session details card (`local.details`).

import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AddIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChatRows } from "./chat-rows.tsx";
import { SideChats } from "./contract.ts";
import { SideChatPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./side-chat.module.css";

const READ = ["chats"] as const;

export function SideChatsSection({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const hold = useHeld(SideChats, { session }, READ);
	if (side === undefined || hold.kind !== "ready" || hold.held.data.chats.length === 0) return null;
	return (
		<div className={styles.section} data-side-chat-section="">
			<ChatRows chats={hold.held.data.chats} onOpen={(conversation) => side.open(SideChatPane, conversation)} />
			{hold.held.can.send === undefined ? null : (
				<Button
					className={styles.fold}
					density="compact"
					hierarchy="tertiary"
					onClick={() => side.open(SideChatPane, undefined)}
				>
					<AddIcon />
					{t("newChat")}
				</Button>
			)}
		</div>
	);
}
