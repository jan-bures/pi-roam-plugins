// The page side: the pane, `/btw` and `/aside`, the buttons under answers, the start marker and the details section.

import { Marker } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf, ForumIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, entryRenderer, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { SideAnswerFoot } from "./answer-foot.tsx";
import { wrapComposer } from "./composer-wrap.tsx";
import { StartEntry } from "./contract.ts";
import { SideChatPane } from "./contract.web.ts";
import { detailsSection } from "./details-contract.ts";
import { SideChatsSection } from "./details-section.tsx";
import { messages } from "./messages.ts";
import { NewSideChat } from "./new-command.ts";
import { sideChatPlugin } from "./plugin.ts";
import { SideChatCommands, SideChatPaneView, SideChatTabName, sideChatRoute } from "./side-chat-pane.tsx";
import { slashList } from "./slash-list.tsx";

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({
			token: SideChatPane,
			title: messages.message("title"),
			icon: ForumIcon,
			component: SideChatPaneView,
			route: sideChatRoute,
			tabs: "each",
			tabName: SideChatTabName,
			commands: SideChatCommands,
		}),
	]);
	self.contribute(Components, [componentOf(AnswerFoot, SideAnswerFoot, { replaces: true })]);
	wrapComposer(host);
	slashList(self);
	command(self, NewSideChat);
	entryRenderer(self, StartEntry, StartMarker);
	detailsSection(self, {
		section: sideChatPlugin.id("chats"),
		title: messages.message("listTitle"),
		order: 10,
		component: SideChatsSection,
	});
});

function StartMarker() {
	const { t } = useMessages(messages);
	return (
		<Marker.Root placement="center">
			<Marker.Label>
				<ForumIcon />
				{t("started")}
			</Marker.Label>
		</Marker.Root>
	);
}
