import {
	admin,
	bool,
	type IdOf,
	isLoopback,
	method,
	nul,
	obj,
	oneOf,
	opt,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { messages } from "./messages.ts";
import { eventsPlugin } from "./plugin.ts";

export const SourceInput = obj({ url: str({ min: 1, max: 2048 }) });

// The address is immutable: editing a subscription cannot retarget an existing sign-in.
export const EventSourceKind = eventsPlugin.thing("source", {
	version: 1,
	make: { for: "people", atLeast: admin },
	input: SourceInput,
	state: { url: str(), signedIn: bool() },
	methods: {
		startSignIn: method(obj({ method: opt(oneOf("oauth", "oauth-loopback")) }), AttemptId),
		signIn: method(obj({ attempt: AttemptId }), nul()),
		signOut: method(obj({}), nul()),
	},
	ticks: {
		read: { label: messages.message("sourceRead"), gives: ["signedIn"], atLeast: viewer },
		use: { label: messages.message("sourceUse"), gives: ["read"], for: "agents", atLeast: viewer },
		edit: {
			label: messages.message("sourceEdit"),
			gives: ["read", "url", "startSignIn", "signIn", "signOut"],
			for: "people",
			atLeast: admin,
		},
	},
});
export const EVENT_FLOW = flowOf(EventSourceKind);
export type EventSourceId = IdOf<typeof EventSourceKind>;
export const EventSourceId = str<EventSourceId>();

/** No embedded secrets: the URL is configuration and appears in policy decisions. */
export function validatedUrl(raw: string): string | undefined {
	const url = URL.parse(raw);
	if (
		!url ||
		raw.length > 2048 ||
		!/^https?:\/\/[^\s?#\\]+$/i.test(raw) ||
		url.username ||
		url.password ||
		url.href.length > 2048
	)
		return;
	if (url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url))) return url.href;
}
