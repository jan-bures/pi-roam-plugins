// The page side: the setting.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CompressIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CompactionSettings } from "./contract.ts";
import { messages } from "./messages.ts";
import { CompactionSettingsPart, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, CompactionSettings, {
		title: messages.message("title"),
		icon: CompressIcon,
		views: [],
		configuration: true,
		settings: { component: CompactionSettingsPart, read: SETTINGS_READ },
	});
});
