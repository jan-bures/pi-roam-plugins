// The server side: a person's save, the agents' lookup, and the hourly clean-up.
//
// A save reads the request as the person saving (their own access decides), writes the files, then answers the request
// as them with the field names alone. Saves run one at a time, so two people answering can't mix their values.

import { join } from "node:path";
import {
	allow,
	type Ctx,
	checkValue,
	constant,
	contribute,
	defineFacet,
	deny,
	type EpochMs,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	SessionRequests,
	untilAborted,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, ServerRuntime, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { answered } from "./ask.ts";
import {
	KEEP_MS,
	SECRET_SWITCHES,
	SecretAnswers,
	SecretAsk,
	SecretFiles,
	SecretRequest,
	SecretToolsKind,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";
import { SecretStore } from "./secret-store.ts";

const SWEEP_MS = 60 * 60 * 1000;

const Switches = secretsPlugin.thingValue(SecretToolsKind, "switches", switchesValue(SECRET_SWITCHES));

/** Outside Pi's data folder: that one is hidden from agents, and is what backups are made of. */
function storeOf({ home }: Pick<ServerRuntime, "home">): SecretStore {
	return new SecretStore(join(home, ".local", "state", "pi-roam-secrets"), KEEP_MS);
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [SecretRequest]);
	serveToolSwitches(host, SecretToolsKind, SECRET_SWITCHES, Switches);

	let saving: Promise<unknown> = Promise.resolve();
	host.serve(
		SecretAnswers,
		({ request }, _principal, _admitted, own) => {
			const runtime = own.registry(ServerRuntime);
			return {
				save: ({ values }, ctx) => {
					const saved = saving.then(() => save(storeOf(runtime.value), request, values, ctx));
					saving = saved.catch(() => {});
					return saved;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("secrets: only a person saves a secret")),
		},
	);

	host.serve(
		SecretFiles,
		(_params, _principal, { session }, own) => {
			const runtime = own.registry(ServerRuntime);
			return {
				reaches: async ({ machine }, ctx) =>
					(await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value === machine &&
					(await agentsHoldWork(session, ctx)),
				find: async ({ request }, ctx) => {
					if (!(await agentsHoldWork(session, ctx)))
						throw forbidden("secrets: this session's agents may not work on Pi's machine");
					// Answers only for a request this session raised.
					const row = await (await ctx.get(SessionRequests, { session })).read({ request }, ctx);
					if (row.type !== SecretRequest.name) throw invalid("args", "secrets: that request asked for no secret");
					if (row.status !== "resolved") return { status: row.status, files: {}, note: NOTES[row.status] };
					const found = await storeOf(runtime.value).find(request);
					if (found === undefined) return { status: row.status, files: {}, note: GONE };
					return { status: row.status, files: found.files, expiresAt: found.expiresAt as EpochMs, note: USE };
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("secrets: a session's agents only"),
				),
		},
	);

	contribute(host, secretsPlugin.id("sweeper"), (own) => {
		const runtime = own.registry(ServerRuntime);
		own.onLive(async (ctx) => {
			const sweep = () =>
				storeOf(runtime.value)
					.sweep()
					.catch((error: unknown) => console.error("secrets: could not delete expired files", error));
			await sweep();
			const timer = setInterval(() => void sweep(), SWEEP_MS);
			timer.unref();
			try {
				await untilAborted(ctx);
			} finally {
				clearInterval(timer);
			}
		});
	});
});

const USE =
	"Read each file inside the command that needs it and never print it. Delete it once nothing needs it any more.";
const GONE = "The files were deleted (24 hours passed, or someone removed them). Ask again only if still needed.";
const NOTES = {
	open: "Nobody has answered yet. End your turn: a notice comes when they do.",
	declined: "The person declined. Don't ask for it in chat or another way; say what is blocked and go on without it.",
	expired: "Nobody answered in time. Don't ask in chat; ask again only if it is still needed.",
	closed: "The request was closed. Ask again only if it is still needed.",
} as const;

/** Saves `values` for `request` and answers it, both as the person calling. */
async function save(
	store: SecretStore,
	request: RequestId,
	values: Readonly<Record<string, string>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Record<string, never>> {
	const held = await ctx.get(Request, { request });
	const view = await withTicks(held, "view")?.read({}, ctx);
	const respond = withTicks(held, "respond");
	if (view?.type !== SecretRequest.name || !view.canAnswer || view.outcome !== null || respond === undefined)
		throw forbidden("secrets: this request can't be answered", { message: messages.message("notOpen") });
	if (checkValue(SecretAsk, view.input) !== undefined) throw mismatch();
	const given = answered(view.input as SecretAsk, values);
	if (given === undefined) throw mismatch();
	try {
		await store.save(request, given);
	} catch (error) {
		// The file system's words (a path, a code) are the log's; no value is in them.
		console.error("secrets: could not write a secret's files", error);
		throw invalid("args", "secrets: the files could not be written", {
			message: messages.message("saveFailed"),
		});
	}
	try {
		const outcome = await respond.answer({ answer: { saved: [...given.keys()] } }, ctx);
		if (outcome?.kind !== "resolved")
			throw forbidden("secrets: the request closed first", { message: messages.message("notOpen") });
	} catch (error) {
		await store.remove(request);
		throw error;
	}
	return {};
}

function mismatch() {
	return invalid("args", "secrets: the values don't match the request's fields", {
		message: messages.message("mismatch"),
	});
}
