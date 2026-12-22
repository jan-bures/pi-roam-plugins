import { arr, int, method, nul, obj, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { Subscription } from "./contract.ts";
import { eventsPlugin } from "./plugin.ts";

const Row = obj({ sub: Subscription, cursor: union([str(), nul()]), seen: arr(str()) });
export type Row = Static<typeof Row>;
const Book = obj({ rows: arr(Row), wakes: arr(obj({ session: str(), at: int(), key: str() })), revision: int() });
export type Book = Static<typeof Book>;
export const Saved = eventsPlugin.document("subscriptions", {
	version: 1,
	schema: Book,
	initial: (): Book => ({ rows: [], wakes: [], revision: 0 }),
	persist: true,
	checkpointWhen: () => true,
});
export const Store = eventsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		revision: int(),
		list: method(obj({}), arr(Subscription)),
		add: method(Subscription, Subscription),
		remove: method(obj({ session: union([SessionId, nul()]), id: union([str(), nul()]) }), obj({})),
	},
});
export const active = (sub: Subscription) => sub.status !== "done" && sub.status !== "paused";
export function add(book: Book, sub: Subscription) {
	const live = book.rows.filter((row) => active(row.sub));
	if (live.length >= 32 || live.filter((row) => row.sub.session === sub.session).length >= 8)
		throw new Error("Too many active subscriptions. Stop one first.");
	// Keep a short history of finished requests, not their payloads.
	while (book.rows.length >= 64) {
		const index = book.rows.findIndex((row) => !active(row.sub));
		if (index < 0) break;
		book.rows.splice(index, 1);
	}
	book.rows.push({ sub, cursor: null, seen: [] });
	book.revision++;
}
export function duplicate(book: Book, sub: Subscription) {
	return book.rows.find(
		({ sub: s }) =>
			active(s) &&
			s.server === sub.server &&
			s.session === sub.session &&
			s.name === sub.name &&
			s.prompt === sub.prompt &&
			s.once === sub.once &&
			JSON.stringify(s.arguments) === JSON.stringify(sub.arguments),
	)?.sub;
}
