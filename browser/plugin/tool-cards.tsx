// The transcript's cards of the browser tools: a line each, and on the one that opened a page the way to the pane.

import { CodeSnippet, FileCard } from "@earendil-works/elanor-react";
import { agentTool, type FacetSelf, type JsonObject } from "@earendil-works/pi-roam/v1";
import { PublicIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type CardCall,
	type Label,
	type NestedCall,
	type ToolCall,
	toolCard,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { BROWSER_SWITCHES, BrowserToolsKind } from "./contract.ts";
import { BrowserPane } from "./contract.web.ts";
import { messages } from "./messages.ts";

export function browserToolCards(self: FacetSelf): void {
	for (const verb of BROWSER_SWITCHES) {
		const label = (call: CardCall): Label => {
			const object = lineOf(verb, call.args.kind === "object" ? call.args.value : {});
			return { kind: "command", verb: messages.message("card", object), object };
		};
		toolCard(self, agentTool(BrowserToolsKind.name, verb), {
			describe: (call) => label(call),
			running: label,
			summary: (count, place) => ({ message: messages.message("cards", count, place), count }),
			detail: Output,
			callDetail: Output,
			...(verb === "open" ? { hasResult: () => true, result: OpenPane, standalone: true, item: OpenPane } : {}),
		});
	}
}

/** What a call did, from the model's arguments; never what it typed, which may be private. */
function lineOf(verb: string, args: JsonObject): string {
	const about = args.url ?? args.go ?? args.ref ?? args.key ?? args.text;
	return verb === "type" || typeof about !== "string" ? verb : `${verb} ${about.slice(0, 100)}`;
}

function Output({ call }: { readonly call: ToolCall | NestedCall }) {
	const text = call.output || ("error" in call ? call.error : undefined);
	return text === undefined || text === "" ? null : <CodeSnippet>{text}</CodeSnippet>;
}

function OpenPane() {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	if (side === undefined) return null;
	const open = () => side.open(BrowserPane);
	return (
		<FileCard.Root>
			<FileCard.Icon>
				<PublicIcon />
			</FileCard.Icon>
			<FileCard.Title render={<button data-browser-open="" onClick={open} type="button" />}>
				{t("title")}
			</FileCard.Title>
			<FileCard.Description>{t("openPane")}</FileCard.Description>
		</FileCard.Root>
	);
}
