import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, PlugConnectIcon, plugin, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { EventToolsKind, SWITCHES } from "./contract.ts";
import { detailsSection } from "./details-contract.ts";
import styles from "./events.module.css";
import { messages } from "./messages.ts";
import { eventsPlugin } from "./plugin.ts";
import { EventSourceKind } from "./source.ts";
import { EventSourceMake, EventSourceSettings, EventSourceStatus } from "./source-forms.tsx";
import { EventsPane, useSubscriptions } from "./subscriptions.tsx";

const Events = plugin("local.mcp-events").sidePart<undefined>("pane");

function DetailsEvents({ session }: { readonly session: SessionId }) {
	const side = useSessionSide();
	const { t } = useMessages(messages);
	const { owner, rows } = useSubscriptions(session);
	if (!owner || side === undefined) return null;
	return (
		<button className={styles.detail} type="button" onClick={() => side.open(Events)}>
			{rows?.length ? t("count", rows.length) : t("manage")}
		</button>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({ token: Events, title: messages.message("title"), icon: PlugConnectIcon, component: EventsPane }),
	]);
	detailsSection(self, {
		section: eventsPlugin.id("session"),
		order: 16,
		title: messages.message("title"),
		component: DetailsEvents,
	});
	thingPage(self, EventSourceKind, {
		title: messages.message("sourceTitle"),
		icon: PlugConnectIcon,
		views: [],
		configuration: true,
		make: { component: EventSourceMake },
		settings: { component: EventSourceSettings },
		status: { component: EventSourceStatus },
	});
	switchesPage(self, EventToolsKind, {
		title: messages.message("toolsTitle"),
		icon: PlugConnectIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: SWITCHES,
		labels: {
			sources: { label: messages.message("sourcesTool") },
			discover: { label: messages.message("discoverTool") },
			subscribe: { label: messages.message("subscribeTool") },
			list: { label: messages.message("listTool") },
			unsubscribe: { label: messages.message("unsubscribeTool") },
		},
	});
});
