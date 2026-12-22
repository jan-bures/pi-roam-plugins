// Where the session's main conversation works: the machine and the folder, whose full path a hover shows and the button
// copies. A machine the reader isn't let in on has no name for them; the folder is what the session itself tells them.

import { CopyButton } from "@earendil-works/elanor-react";
import { fromHome, type SessionId } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ComputerIcon, FolderIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import styles from "./details.module.css";
import { messages } from "./messages.ts";

const HOME = ["home"] as const;

export function LocationRows(props: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const { session, conversation } = props;
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	const at = where.kind === "ready" ? where.chosen : null;
	const machines = useMachines(session);
	const files = useHeld(Files, at === null ? undefined : { workspace: session, machine: at.machine }, HOME);
	if (at === null || machines.kind !== "ready") return null;
	const machine = machines.rows.find((row) => row.machine === at.machine)?.name;
	const home = files.kind === "ready" ? files.held.data.home : undefined;
	const path = (home?.kind === "found" ? fromHome(at.folder, home.home) : undefined) ?? at.folder;
	// The folder's own name always shows; a long way to it is cut.
	const name = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
	return (
		<>
			<div className={styles.row}>
				<ComputerIcon aria-hidden className={styles.icon} />
				<span className={styles.cut}>{machine ?? t("machineGone")}</span>
			</div>
			<div className={styles.row}>
				<FolderIcon aria-hidden className={styles.icon} />
				<span className={styles.path} data-details-folder="" title={at.folder}>
					<span className={styles.cut}>{path.slice(0, name)}</span>
					<span className={styles.last}>{path.slice(name)}</span>
				</span>
				<CopyButton
					aria-label={t("copyFolder")}
					className={styles.copy}
					copiedLabel={t("copied")}
					errorLabel={t("copyFailed")}
					hierarchy="tertiary"
					value={at.folder}
				/>
			</div>
		</>
	);
}
