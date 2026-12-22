// The page side: the composer's call button, and the call itself.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { CallButton } from "./call-button.tsx";
import { CallHold } from "./call-hold.tsx";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "controls", part: voicePlugin.id("call"), component: CallButton });
	pageHold(self, CallHold);
});
