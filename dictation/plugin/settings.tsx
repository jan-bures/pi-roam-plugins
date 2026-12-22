// Dictation's Settings: which speech model is used, and how to get one.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	ActionRow,
	DownloadIcon,
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { DictationSettings as Kind } from "./contract.ts";
import styles from "./dictate.module.css";
import { messages } from "./messages.ts";
import { MODEL_ARCHIVE, VAD_FILE } from "./release.ts";

export const SETTINGS_READ = ["folder", "model", "download"] as const;

type Props = ThingSettingsProps<typeof Kind, typeof SETTINGS_READ>;

const FROM = { chosen: "fromChosen", downloaded: "fromDownloaded", droid: "fromDroid" } as const;
const FAILED = {
	network: "downloadNetwork",
	checksum: "downloadChecksum",
	space: "downloadSpace",
	unpack: "downloadUnpack",
} as const;

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

export function DictationSettingsPart(props: Props) {
	const { t } = useMessages(messages);
	const { folder, model } = props.held.data;
	const found = model.kind === "found";
	return (
		<Stack gap="small">
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<ValueRow
					data={{ "data-dictation-model": model.kind }}
					description={found ? t(FROM[model.from], model.folder) : folder === "" ? undefined : t("chosenMissing")}
					label={t("model")}
					value={t(found ? "modelFound" : "modelMissing")}
				/>
				<FolderRow {...props} />
			</RowList>
			{found ? null : <GetModel {...props} />}
		</Stack>
	);
}

function FolderRow({ held, readOnly }: Props) {
	const { t } = useMessages(messages);
	const { folder } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	// Typed and not saved yet; none: the field follows the folder in use.
	const [draft, setDraft] = useState<string>();
	if (edit === undefined) return folder === "" ? null : <ValueRow description={folder} label={t("folder")} />;
	const save = async () => {
		if (draft === undefined) return;
		const result = await action.run((ctx) => edit.setFolder({ folder: draft.trim() }, ctx));
		if (result.kind === "done") setDraft((now) => (now === draft ? undefined : now));
	};
	return (
		<>
			<InputRow
				data={{ "data-dictation-folder": "" }}
				description={t("folderLine")}
				end={
					draft === undefined || draft === folder ? undefined : (
						<Button hierarchy="secondary" onClick={() => void save()} pending={action.pending}>
							{t("save")}
						</Button>
					)
				}
				label={t("folder")}
				onChange={setDraft}
				onSubmit={() => void save()}
				placeholder={t("folderPlaceholder")}
				value={draft ?? folder}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

function GetModel({ held, readOnly }: Props) {
	const { t } = useMessages(messages);
	const { download } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const under = download.kind === "running" || download.kind === "unpacking";
	const size = MODEL_ARCHIVE.bytes + VAD_FILE.bytes;
	return (
		<>
			<RowHeading>{t("getModel")}</RowHeading>
			<RowNote>{t("getNote")}</RowNote>
			<RowList>
				<ValueRow description={MODEL_ARCHIVE.url} label={t("source")} />
				<ValueRow label={t("size")} value={t("sizeValue", megabytes(size))} />
				<ValueRow description={<span className={styles.code}>{MODEL_ARCHIVE.sha256}</span>} label={t("checksum")} />
				{edit === undefined ? null : under ? (
					<ValueRow
						control={
							<Button
								hierarchy="secondary"
								onClick={() => void action.run((ctx) => edit.cancelDownload({}, ctx))}
								pending={action.pending}
							>
								{t("cancel")}
							</Button>
						}
						label={
							download.kind === "unpacking"
								? t("unpacking")
								: t("downloading", megabytes(download.received), megabytes(MODEL_ARCHIVE.bytes))
						}
					/>
				) : (
					<ActionRow
						data={{ "data-dictation-download": "" }}
						disabled={action.pending}
						Icon={DownloadIcon}
						label={t("download")}
						onChoose={() => void action.run((ctx) => edit.startDownload({}, ctx))}
					/>
				)}
			</RowList>
			<ErrorLine text={action.error ?? (download.kind === "failed" ? t(FAILED[download.why]) : undefined)} />
		</>
	);
}
