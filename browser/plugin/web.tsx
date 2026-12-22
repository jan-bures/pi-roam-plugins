// The browser on the page: its pane beside the chat, picks in messages, the tools' cards and their switches.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, command, PublicIcon, useCommand } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import {
	composerPart,
	SessionParts,
	type SideCommandsProps,
	sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { BrowserPaneView } from "./browser-pane.tsx";
import { BridgePart } from "./composer-bridge.ts";
import { BROWSER_SWITCHES, BrowserToolsKind, PickMention } from "./contract.ts";
import { BrowserPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { browserPlugin } from "./plugin.ts";
import { browserToolCards } from "./tool-cards.tsx";

const OpenBrowser = { id: browserPlugin.id("open"), title: messages.message("openPane"), icon: PublicIcon };

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({
			token: BrowserPane,
			title: messages.message("title"),
			icon: PublicIcon,
			component: BrowserPaneView,
			// The browser is the session's one: the address says only that the pane shows.
			route: {
				parse: (segments) => (segments.length === 0 ? { value: undefined, inner: [] } : undefined),
				format: () => [],
			},
			commands: Commands,
		}),
	]);
	command(self, OpenBrowser);
	composerPart(self, { slot: "below", part: browserPlugin.id("picks"), component: BridgePart });
	mentionType(self, PickMention, {
		title: messages.message("title"),
		icon: PublicIcon,
		open: () => ({ kind: "side", show: (side) => side.open(BrowserPane) }),
		describe: () => messages.message("pickTitle"),
	});
	browserToolCards(self);
	switchesPage(self, BrowserToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: PublicIcon,
		switches: BROWSER_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			open: { label: messages.message("toolOpen") },
			navigate: { label: messages.message("toolNavigate") },
			snapshot: { label: messages.message("toolSnapshot") },
			click: { label: messages.message("toolClick") },
			type: { label: messages.message("toolType") },
			press: { label: messages.message("toolPress") },
			select: { label: messages.message("toolSelect") },
			scroll: { label: messages.message("toolScroll") },
			wait: { label: messages.message("toolWait") },
			evaluate: { label: messages.message("toolEvaluate"), line: messages.message("toolEvaluateLine") },
			screenshot: { label: messages.message("toolScreenshot") },
			console: { label: messages.message("toolConsole") },
			close: { label: messages.message("toolClose") },
		},
	});
});

function Commands({ open }: SideCommandsProps<string | undefined>) {
	useCommand(OpenBrowser, () => open());
	return null;
}
