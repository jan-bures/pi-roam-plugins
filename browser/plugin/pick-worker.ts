// What the agent reads of an element or a page a person picked in the browser: what it is and where, and its picture.

import type { FacetSelf, SessionId } from "@earendil-works/pi-roam/v1";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { PickMention } from "./contract.ts";
import { BrowserTools } from "./own.ts";
import { UNTRUSTED } from "./tools.ts";

export function pickMentions(self: FacetSelf, session: SessionId): void {
	mentionExpander(self, PickMention, {
		ids: ({ pick }) => [["pick", pick]],
		available: async (_subject, _at, ctx) => {
			const { may } = await (await ctx.get(BrowserTools, { session })).may({}, ctx);
			return { kind: may ? "readable" : "unavailable" };
		},
		expand: async ({ pick, what, url, selector, tag, text, box }, _at, budget, ctx) => {
			const about = [
				`A person picked this ${what === "page" ? "page" : "element"} in the Browser pane. ${UNTRUSTED}`,
				JSON.stringify({ url, selector, tag, text, box }),
			].join("\n");
			const { jpeg } =
				budget.images > 0 ? await (await ctx.get(BrowserTools, { session })).picture({ pick }, ctx) : {};
			return {
				kind: "expanded",
				attributes: [],
				content: [
					{ type: "text", text: about },
					...(jpeg === undefined ? [] : [{ type: "image" as const, data: jpeg, mimeType: "image/jpeg" }]),
				],
				...(jpeg === undefined
					? { cut: "its picture is no longer kept; look at the page with your browser tools" }
					: {}),
			};
		},
	});
}
