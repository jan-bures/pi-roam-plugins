// Sections as other plugins add them: out of order, one saying nothing, one that fails.
import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { detailsSection } from "./details-contract.ts";
import { messages } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	const title = messages.message("late");
	detailsSection(self, { section: "test.sections.late", title, order: 20, component: Late });
	detailsSection(self, {
		section: "test.sections.early",
		title: messages.message("early"),
		order: 10,
		component: Early,
	});
	detailsSection(self, { section: "test.sections.silent", title, order: 15, component: () => null });
	detailsSection(self, { section: "test.sections.broken", title, order: 16, component: Broken });
});

function Late({ session }: { readonly session: SessionId }) {
	return <div data-stub-late={session}>Weekly 50%</div>;
}

function Early() {
	return <div data-stub-early={useOpenConversation() === undefined ? "closed" : "opens"}>Why frost?</div>;
}

function Broken(): never {
	throw new Error("stub: broken on purpose");
}
