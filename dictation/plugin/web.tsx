// The page side: the composer's microphone, its keys, and Settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, thingPage } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Dictate, Discard } from "./commands.ts";
import { DictationSettings } from "./contract.ts";
import { DictateButton } from "./dictate.tsx";
import { messages } from "./messages.ts";
import { MicIcon } from "./mic-icon.tsx";
import { dictationPlugin } from "./plugin.ts";
import { DictationSettingsPart, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "controls", part: dictationPlugin.id("dictate"), component: DictateButton });
	command(self, Dictate);
	command(self, Discard);
	thingPage(self, DictationSettings, {
		title: messages.message("title"),
		icon: MicIcon,
		views: [],
		settings: { component: DictationSettingsPart, read: SETTINGS_READ },
	});
});
