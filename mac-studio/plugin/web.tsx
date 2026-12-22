import { Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ComputerIcon,
	ErrorLine,
	RowList,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelsRefreshedRow, ModelsRow, PromptCacheSettings } from "@earendil-works/pi-roam/v1/web/providers";
import { MacStudioModels } from "./contract.ts";
import { messages } from "./messages.ts";

const STATUS_READ = ["info"] as const;
const SETTINGS_READ = ["info", "models", "modelsRefreshedAt", "promptCache"] as const;

function MacStudioStatus({ held }: ThingSettingsProps<typeof MacStudioModels, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	const { status } = held.data.info;
	return <Text>{t(status === "signedIn" ? "statusConnected" : "statusNeedsKey")}</Text>;
}

function MacStudioSettings({
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof MacStudioModels, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const { info, models, modelsRefreshedAt, promptCache } = held.data;
	const refresh = readOnly ? undefined : held.can.manage?.refreshModels;
	const refreshing = useAction(held.can.manage);

	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<ModelsRow models={models.rows} providerName={info.providerName} />
				<ModelsRefreshedRow
					refresh={
						refresh === undefined
							? undefined
							: {
									run: () => void refreshing.run((ctx) => refresh({}, ctx)),
									pending: refreshing.pending,
								}
					}
					refreshedAt={modelsRefreshedAt}
				/>
				<ValueRow label={t("gateway")} value={t("gatewayFrom")} />
			</RowList>
			<ErrorLine text={refreshing.error} />
			<PromptCacheSettings
				promptCache={promptCache}
				provider={thing}
				set={readOnly ? undefined : held.can.manage?.setPromptCache}
			/>
		</Stack>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, MacStudioModels, {
		title: messages.message("kindTitle"),
		icon: ComputerIcon,
		views: [],
		settings: { component: MacStudioSettings, read: SETTINGS_READ },
		status: { component: MacStudioStatus, read: STATUS_READ },
	});
	self.contribute(Translations, messages.translations);
});
