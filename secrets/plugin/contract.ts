// The plugin's declarations, imported by every facet. The rule they keep: a secret's value appears in one place only,
// `SecretAnswers.save`'s argument. A request's input and answer are stored in Pi's database, so neither holds a value.

import {
	arr,
	bool,
	EpochMs,
	map,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type RequestId,
	Server,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";

/** A request's id. */
export const RequestKey = str<RequestId>({ min: 1, max: 128 });

/** The longest value a person can save. */
export const VALUE_MAX = 4096;

/** How long a saved secret's file lives. */
export const KEEP_MS = 24 * 60 * 60 * 1000;

/** A field's name: an environment variable's, and its file's. */
export const FieldName = str({ pattern: "^[A-Za-z_][A-Za-z0-9_]{0,63}$" });

/** One value asked for. */
export const SecretField = obj({
	name: FieldName,
	label: opt(str({ min: 1, max: 120 })),
	placeholder: opt(str({ max: 120 })),
	/** `false`: shown as typed (a user name, a host). Masked otherwise. */
	secret: opt(bool()),
	optional: opt(bool()),
});
export type SecretField = Static<typeof SecretField>;

/** What a request asks. */
export const SecretAsk = obj({
	label: str({ min: 1, max: 120 }),
	fields: arr(SecretField, { min: 1, max: 8 }),
	url: opt(str({ max: 2000 })),
});
export type SecretAsk = Static<typeof SecretAsk>;

/** The card. Its answer names the fields saved, never their values. */
export const SecretRequest = secretsPlugin.request("request", {
	version: 1,
	input: SecretAsk,
	answer: obj({ saved: arr(FieldName) }),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	lasts: KEEP_MS,
	title: messages.message("requestTitle"),
	describe: ({ label }) => label,
	waiting: "Waiting for a person to enter the secret",
});

/** The page's way to save: one request's values, by a person who may answer it. Saving answers the request. */
export const SecretAnswers = secretsPlugin.remote("answers", {
	version: 1,
	params: { request: RequestKey },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		save: method(obj({ values: map(str({ max: VALUE_MAX })) }), obj({})),
	},
});

/** Where a request stands, and the saved files' paths by field. */
export const SecretFilesAnswer = obj({
	status: oneOf("open", "resolved", "declined", "expired", "closed"),
	files: map(str()),
	expiresAt: opt(EpochMs),
	note: str(),
});

/** The agents' side, held by a session's worker: whether secrets reach `machine`, and a request's files. */
export const SecretFiles = secretsPlugin.remote("files", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		reaches: method(obj({ machine: MachineId }), bool()),
		find: method(obj({ request: RequestKey }), SecretFilesAnswer),
	},
});

export const SECRET_SWITCHES = ["request", "files"] as const;

/** The agents' tools (`local__secrets__tools__request`), one switch each. */
export const SecretToolsKind = secretsPlugin.thing("tools", toolSwitches(SECRET_SWITCHES, "Secret requests"));
