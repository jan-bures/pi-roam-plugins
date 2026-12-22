// The page side: the details' button, card and side view, the registry other plugins add sections to, and the composer
// footer that lends its figures.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { wrapChatView } from "./chat-shift.tsx";
import { type DetailsSection, DetailsSections } from "./contract.web.ts";
import { LendingFooter } from "./figures.tsx";
import { DetailsHost } from "./host.tsx";
import { messages } from "./messages.ts";
import { DetailsIcon, DetailsPane, ToggleDetails } from "./own.web.ts";
import { DetailsView } from "./panel.tsx";

export default defineFacet((host, self) => {
	host.serve(DetailsSections, {
		compose: (table, { report }) => {
			const sections = new Map<string, { readonly entry: DetailsSection; readonly plugin: string }>();
			for (const { value, plugin } of table) {
				for (const entry of value) {
					const taken = sections.get(entry.section);
					if (taken === undefined) sections.set(entry.section, { entry, plugin });
					else report({ message: `"${entry.section}" is contributed twice`, plugins: [taken.plugin, plugin] });
				}
			}
			return [...sections.values()].map(({ entry }) => entry).sort((a, b) => a.order - b.order);
		},
	});
	wrapChatView(host);
	command(self, ToggleDetails);
	self.contribute(SessionParts, [
		sidePart({
			token: DetailsPane,
			title: messages.message("details"),
			icon: DetailsIcon,
			component: DetailsView,
			commands: DetailsHost,
		}),
	]);
	self.contribute(Components, [componentOf(ComposerFooterView, LendingFooter, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
