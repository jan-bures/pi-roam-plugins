// `/btw` and `/aside` in the composer's `/` list. A pick only writes the command; the send takes it (`composer-wrap`).

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { messages } from "./messages.ts";
import { sideChatPlugin } from "./plugin.ts";
import { SIDE_COMMANDS } from "./side-command.ts";

export function slashList(self: FacetSelf): void {
	composerPart(self, {
		slot: "suggestions",
		part: sideChatPlugin.id("commands"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("listTitle"), source: SideCommands },
	});
}

function SideCommands({ query, where, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const hint = t("commandHint");
	const inChat = where.conversation !== undefined;
	useEffect(() => {
		const items = SIDE_COMMANDS.map((name) => ({
			key: name,
			label: name,
			hint,
			score: rankLabel(query, name),
			insert: `/${name} `,
		}));
		report({ query, items: inChat ? items.filter(({ score }) => score > 0) : [], done: true });
	}, [query, report, inChat, hint]);
	return null;
}
