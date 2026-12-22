// The page side: the card's form and the tools' switches in Settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, KeyIcon, requestForm } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SECRET_SWITCHES, SecretRequest, SecretToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { SecretForm } from "./secret-form.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	requestForm(self, SecretRequest, SecretForm, {
		icon: KeyIcon,
		title: messages.message("requestTitle"),
		keepDraft: true,
	});
	switchesPage(self, SecretToolsKind, {
		title: messages.message("kindTitle"),
		icon: KeyIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: SECRET_SWITCHES,
		labels: {
			request: { label: messages.message("toolRequest") },
			files: { label: messages.message("toolFiles") },
		},
	});
});
