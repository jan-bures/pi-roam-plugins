// The page side: the usage page (in the main area and beside a chat), the rail's link, the title bar's figure, the details panel's section and the agents' tool switch.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, MonitoringIcon, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { USAGE_SWITCHES, UsagePageKind, UsageToolsKind, UsageView } from "./contract.ts";
import { detailsSection } from "./details-contract.ts";
import { DetailsLimits } from "./details-limits.tsx";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";
import { RailLink } from "./rail-link.tsx";
import { figureParts } from "./usage-figure.tsx";
import { UsagePage, UsagePane } from "./usage-page.tsx";
import { UsagePaneEntry } from "./usage-place.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, UsagePageKind, {
		title: messages.message("title"),
		icon: MonitoringIcon,
		views: [{ id: UsageView, title: messages.message("title"), area: "main", component: UsagePage }],
		configuration: true,
	});
	const { Figure, InSession } = figureParts();
	pageHold(self, Figure);
	self.contribute(SessionParts, [
		sidePart({
			token: UsagePaneEntry,
			title: messages.message("title"),
			icon: MonitoringIcon,
			component: UsagePane,
			commands: InSession,
		}),
	]);
	detailsSection(self, {
		section: usagePlugin.id("limits"),
		title: messages.message("detailsTitle"),
		order: 20,
		component: DetailsLimits,
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: usagePlugin.id("rail-link"), order: 21, component: RailLink },
	]);
	switchesPage(self, UsageToolsKind, {
		title: messages.message("kindTitle"),
		icon: MonitoringIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: USAGE_SWITCHES,
		labels: {
			limits: { label: messages.message("toolLimits"), line: messages.message("toolLimitsNote") },
		},
	});
});
