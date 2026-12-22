// The page side: the Schedules page, the same beside a chat, the rail's link, the details section and the agents' tools' switches in Settings.
import { defineFacet, Translations, type ViewId } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, CheckRow, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { SCHEDULE_SWITCHES, SchedulesPageKind, ScheduleToolsKind } from "./contract.ts";
import { detailsSection } from "./details-contract.ts";
import { DetailsSchedules } from "./details-schedules.tsx";
import { messages } from "./messages.ts";
import { schedulesPlugin } from "./plugin.ts";
import { RailLink } from "./rail-link.tsx";
import { SchedulesPane, schedulesRoute } from "./route.ts";
import { SchedulesPaneView, SchedulesView } from "./schedules-screen.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, SchedulesPageKind, {
		title: messages.message("title"),
		icon: CalendarMonthIcon,
		views: [
			{
				id: schedulesPlugin.id("view") as ViewId,
				title: messages.message("title"),
				area: "main",
				component: SchedulesView,
				route: schedulesRoute,
			},
		],
	});
	self.contribute(SessionParts, [
		sidePart({
			token: SchedulesPane,
			title: messages.message("title"),
			icon: CalendarMonthIcon,
			component: SchedulesPaneView,
			route: schedulesRoute,
			// A form half filled in stays while the chat shows in its place.
			keepMounted: true,
		}),
	]);
	detailsSection(self, {
		section: schedulesPlugin.id("session"),
		title: messages.message("title"),
		order: 15,
		component: DetailsSchedules,
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: schedulesPlugin.id("rail-link"), order: 20, component: RailLink },
	]);
	switchesPage(self, ScheduleToolsKind, {
		title: messages.message("kindTitle"),
		icon: CalendarMonthIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: SCHEDULE_SWITCHES,
		labels: {
			list: { label: messages.message("toolList") },
			create: { label: messages.message("toolCreate") },
			update: { label: messages.message("toolUpdate") },
			delete: { label: messages.message("toolDelete") },
			run: { label: messages.message("toolRun") },
		},
	});
});
