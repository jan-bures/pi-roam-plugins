// A webhook's address and secret, shown once: they are in this component's props and nowhere else.

import { Button, CopyButton, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import { LinkIcon, RowSheet, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Hook } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./schedules.module.css";

export function HookSheet({ hook, onClose }: { readonly hook: Hook; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	return (
		<RowSheet
			data={{ "data-schedule-hook": "" }}
			Icon={LinkIcon}
			line={t("onWebhook")}
			onClose={onClose}
			title={t("hookTitle")}
		>
			{({ close }) => (
				<Stack align="stretch" className={styles.hook} gap="medium">
					<Text>{t("hookOnce")}</Text>
					<Value label={t("hookAddress")} value={`${window.location.origin}${hook.path}`} />
					{hook.secret === undefined ? null : <Value label={t("hookSecret")} value={hook.secret} />}
					<Text className={styles.quiet}>{t("hookType")}</Text>
					<Text className={styles.quiet}>{t("hookReach")}</Text>
					<Stack align="end">
						<Button onClick={close}>{t("close")}</Button>
					</Stack>
				</Stack>
			)}
		</RowSheet>
	);
}

function Value({ label, value }: { readonly label: string; readonly value: string }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.value}>
			<Text className={styles.quiet}>{label}</Text>
			<div className={styles.valueRow}>
				<InlineCode className={styles.code}>{value}</InlineCode>
				<CopyButton
					aria-label={`${t("copy")}: ${label}`}
					copiedLabel={t("copied")}
					errorLabel={t("copyFailed")}
					value={value}
				/>
			</div>
		</div>
	);
}
