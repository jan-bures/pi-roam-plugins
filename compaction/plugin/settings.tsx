// Compaction's Settings: the one number.

import { Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow } from "@earendil-works/pi-roam/v1/web/harness";
import { type CompactionSettings as Kind, WHEN_FULL } from "./contract.ts";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["after"] as const;

const PRESETS = [WHEN_FULL, 100_000, 200_000, 300_000, 400_000, 500_000, 600_000, 800_000];

export function CompactionSettingsPart({ held, readOnly }: ThingSettingsProps<typeof Kind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	return (
		<Stack gap="small">
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<LimitRow
					data={{ "data-compaction-after": String(held.data.after) }}
					description={t("afterHelp")}
					format={(after) => (after === WHEN_FULL ? t("full") : t("tokens", after.toLocaleString()))}
					label={t("after")}
					{...(edit === undefined
						? {}
						: { onPick: (after) => void action.run((ctx) => edit.setAfter({ after }, ctx)) })}
					pending={action.pending}
					presets={PRESETS}
					value={held.data.after}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
