import {
	arr,
	bool,
	int,
	type JsonValue,
	map,
	method,
	obj,
	oneOf,
	opt,
	type Schema,
	Server,
	SessionId,
	type Static,
	str,
	ThingId,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { eventsPlugin } from "./plugin.ts";

export const ById = obj({ id: str({ min: 1, max: 100 }) });
export const Draft = obj({
	server: ThingId,
	name: str({ min: 1, max: 300 }),
	arguments: opt(map(unknown() as Schema<JsonValue>)),
	once: opt(bool()),
	prompt: str({ min: 1, max: 4000, pattern: "\\S" }),
});
export type Draft = Static<typeof Draft>;
export const Subscription = obj({
	id: str(),
	session: SessionId,
	server: ThingId,
	label: str(),
	name: str(),
	arguments: map(unknown() as Schema<JsonValue>),
	once: bool(),
	prompt: str(),
	status: oneOf("connecting", "listening", "retrying", "paused", "done"),
	note: str(),
	delivered: int(),
	lastAt: int(),
	gap: bool(),
});
export type Subscription = Static<typeof Subscription>;
const common = { list: method(obj({}), arr(Subscription)), remove: method(ById, obj({})) };
export const EventBook = eventsPlugin.remote("book", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { revision: int() },
	methods: common,
});
export const Sources = arr(obj({ server: ThingId, label: str() }));
export const Catalogue = arr(
	obj({
		name: str(),
		description: opt(str()),
		delivery: arr(str()),
		inputSchema: opt(unknown() as Schema<JsonValue>),
		payloadSchema: opt(unknown() as Schema<JsonValue>),
	}),
);
export const AgentEvents = eventsPlugin.remote("agent-events", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		...common,
		sources: method(obj({}), Sources),
		discover: method(obj({ server: ThingId }), Catalogue),
		subscribe: method(Draft, Subscription),
	},
});
export const SWITCHES = ["sources", "discover", "subscribe", "list", "unsubscribe"] as const;
export const EventToolsKind = eventsPlugin.thing("tools", toolSwitches(SWITCHES, "MCP events"));
