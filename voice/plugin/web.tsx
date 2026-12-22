// The page side: the composer's call button, and the call itself.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, pageHold } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { CallButton } from "./call-button.tsx";
import { CallHold } from "./call-hold.tsx";
import { CallIcon } from "./call-icons.tsx";
import { VOICE_SWITCHES, VoiceToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "controls", part: voicePlugin.id("call"), component: CallButton });
	pageHold(self, CallHold);
	switchesPage(self, VoiceToolsKind, {
		title: messages.message("toolsTitle"),
		icon: CallIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: VOICE_SWITCHES,
		labels: { hang_up: { label: messages.message("toolHangUp") } },
	});
});
