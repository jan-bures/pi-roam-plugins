import {
	type Caller,
	type Ctx,
	callerKeyOf,
	contribute,
	type FacetHost,
	forbidden,
	invalid,
	keyed,
	method,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	str,
	ThingId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
	callerOf,
	type McpClient,
	OwnerAccess,
	policyRefusal,
	runBlock,
	StreamableHttpTransport,
	sameRuns,
	ThingBlocks,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	type CredentialFlow,
	CredentialFlows,
	CredentialSignIns,
	type OAuthReturnHandler,
	OAuthReturnReceiver,
	saveSignInCredential,
} from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { messages } from "./messages.ts";
import { authorize, newClient, provider, serialized } from "./oauth.ts";
import { eventsPlugin } from "./plugin.ts";
import { EVENT_FLOW, EventSourceKind, SourceInput, validatedUrl } from "./source.ts";
import { eventFetch } from "./wire.ts";

type Context = Ctx<PiRoamPrincipal>;
const kind = EventSourceKind.name;
const runs = (url: string) => ({ kind: "url", url }) as const;
const RecordSchema = obj({ url: str(), token: str(), generation: str() });
const empty = () => ({ url: "", token: "", generation: "" });
const Data = eventsPlugin.document("source-data", {
	version: 1,
	schema: RecordSchema,
	keyed: true,
	persist: true,
	initial: empty,
	checkpointWhen: () => true,
});
const Store = eventsPlugin.local("source-store", {
	version: 1,
	params: {},
	members: {
		records: keyed(RecordSchema),
		make: method(obj({ thing: ThingId, url: str() })),
		change: method(obj({ thing: ThingId, person: PersonId, attempt: opt(AttemptId) })),
		remove: method(obj({ thing: ThingId })),
	},
});
const Access = eventsPlugin.local("source-access", {
	version: 1,
	params: { thing: ThingId },
	members: { current: RecordSchema },
});

async function owner(caller: Caller, ctx: Context) {
	if (caller.kind === "person" && (await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value)
		return caller.person;
	throw forbidden("Only a Pi owner can manage event sources.");
}

function serveStore(host: FacetHost<PiRoamPrincipal>) {
	host.serve(Store, (_, self) => {
		const records = self.document(Data);
		const secrets = self.get(Secrets, {});
		// Recover a crash between storing a candidate, committing its selection and retiring the old one.
		const clean = async (thing: ThingId, ctx: import("@earendil-works/pi-roam/v1").Context) => {
			const token = (await records.get(thing, ctx))?.token;
			await secrets.keepOnly({ thing, tokens: token ? [token] : [] }, ctx);
		};
		self.open(
			async (ctx) => {
				for await (const key of records.keys(ctx)) await clean(key as ThingId, ctx);
			},
			() => {},
		);
		return {
			records,
			make: ({ thing, url }, ctx) =>
				serialized(thing, async () => {
					await records.change(
						thing,
						(draft) => {
							draft.url = url;
							draft.generation = uuidv7();
							draft.token = "";
						},
						ctx,
					);
					return null;
				}),
			remove: ({ thing }, ctx) =>
				serialized(thing, async () => {
					await records.retire(thing, ctx);
					return null;
				}),
			change: ({ thing, person, attempt }, ctx) =>
				serialized(thing, async () => {
					const who = await ctx.get(OwnerAccess, { callerKey: callerKeyOf({ kind: "person", person }) });
					const blocks = await ctx.get(ThingBlocks, { thing, kind });
					const url = (await records.get(thing, ctx))?.url;
					if (!url || !who.owner.value) throw forbidden("Event source unavailable");
					try {
						const token =
							attempt === undefined
								? ""
								: (
										await saveSignInCredential(
											{ thing, person, attempt, binding: "thing", flow: EVENT_FLOW },
											(credential) => {
												if ((credential as { serverUrl: string }).serverUrl !== url)
													throw invalid("args", "Event source changed");
												return { value: credential, metadata: null };
											},
											ctx,
										)
									).token;
						await self.tx(async (tx) => {
							const draft = await tx.draft(records, thing);
							if (draft.url !== url) throw forbidden("Event source changed");
							tx.check(() => {
								if (!who.owner.value) throw forbidden("Owner required");
								const block = runBlock(blocks.judged.value, runs(url));
								if (token && block) throw policyRefusal(kind, block);
							});
							draft.token = token;
							draft.generation = uuidv7();
						}, ctx);
					} finally {
						await clean(thing, ctx);
					}
					return null;
				}),
		};
	});
	host.serve(Access, ({ thing }, self) => {
		const record = self.get(Store, {}).records.at(thing);
		const blocks = self.get(ThingBlocks, { thing, kind });
		return {
			current: self.derive([record, blocks.judged], ([record, judged]) =>
				record.url && !runBlock(judged, runs(record.url)) ? record : empty(),
			),
		};
	});
}

// A client or browser interaction stays valid only for the sign-in and policy it opened under.
async function allowed(thing: ThingId, ctx: Context) {
	const { current } = await ctx.get(Access, { thing });
	const { generation, url, token } = current.value;
	if (!generation || !url) throw forbidden("Event source unavailable");
	const gate = new AbortController();
	const watch = await current.watch(ctx);
	watch.start(async (call) => {
		if (call.kind !== "value" || call.value.generation !== generation) gate.abort();
	});
	void watch.closed.then(() => gate.abort());
	const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, gate.signal]) : gate.signal;
	if (current.value.generation !== generation || signal.aborted) {
		await watch.stop();
		throw forbidden("Event source unavailable");
	}
	return { url, token, signal, stop: () => watch.stop() };
}

function signIn(returns: () => OAuthReturnHandler | undefined): CredentialFlow {
	return {
		flow: EVENT_FLOW,
		methods: [
			{ method: "oauth", label: messages.message("sourceSignIn"), browser: true },
			{ method: "oauth-loopback", label: messages.message("sourceLoopback"), browser: true },
		],
		failures: "own",
		async run(interaction, { thing, method, browserOrigin }, ctx) {
			try {
				if (!thing) throw new Error();
				const access = await allowed(thing, ctx);
				try {
					const receiver = returns();
					const https =
						method === "oauth" && browserOrigin?.startsWith("https://") && receiver
							? { receiver, browserOrigin }
							: undefined;
					return await authorize(
						access.url,
						interaction,
						AbortSignal.any([access.signal, interaction.signal]),
						https,
					);
				} finally {
					await access.stop();
				}
			} catch {
				throw new Error("Could not sign in to this event source. Check the URL and try again.");
			}
		},
	};
}

// Server only. The caller checks the subscribing session's Use permission and closes its own client.
export async function connect(thing: ThingId, ctx: Context): Promise<McpClient> {
	const access = await allowed(thing, ctx);
	const { signal, url, token } = access;
	const client = newClient();
	const close = () => void client.close().catch(() => {});
	try {
		const authProvider = token ? provider(await ctx.get(Secrets, {}), thing, url, token) : undefined;
		signal.throwIfAborted();
		signal.addEventListener("abort", close, { once: true });
		client.onClose(() => {
			signal.removeEventListener("abort", close);
			void access.stop().catch(() => {});
		});
		await client.connect(
			new StreamableHttpTransport({ url, fetch: eventFetch, ...(authProvider ? { authProvider } : {}) }),
		);
		signal.throwIfAborted();
		return client;
	} catch {
		close();
		await access.stop();
		throw new Error("Could not connect to this event source. Check the address and sign-in.");
	}
}

export function serveSources(host: FacetHost<PiRoamPrincipal>) {
	serveStore(host);
	contribute(host, eventsPlugin.id("source-sign-in"), (self) => {
		const receiver = self.registry(OAuthReturnReceiver);
		self.contribute(CredentialFlows, [signIn(() => receiver.value)]);
	});
	thingServer(host, EventSourceKind, {
		policy: {
			restrict: {
				runs: {
					prepared: SourceInput,
					prepare: async ({ url }, { by }, ctx) => {
						await owner(callerOf(by), ctx);
						const parsed = validatedUrl(url);
						if (!parsed)
							throw invalid("args", "Expected HTTPS or local HTTP without credentials, query or fragment");
						return { url: parsed };
					},
					runsOf: ({ url }) => runs(url),
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						const row = await things.judgedRow({ thing }, ctx);
						if (!row) return;
						const url = (await (await ctx.get(Store, {})).records.get(thing, ctx))?.url;
						if (url && row.runs && sameRuns(row.runs, runs(url))) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns(
							{
								thing,
								token,
								current: url
									? { kind: "known", runs: runs(url) }
									: { kind: "unknown", why: "Missing event source" },
							},
							ctx,
						);
					},
				},
			},
		},
		making: async ({ thing, prepared, by }, ctx) => {
			await owner(callerOf(by), ctx);
			if (!prepared || validatedUrl(prepared.url) !== prepared.url) throw invalid("args", "Invalid event source");
			await (await ctx.get(Store, {})).make({ thing, url: prepared.url }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Store, {})).remove({ thing }, ctx);
		},
		implement: ({ thing, self, caller }) => {
			const store = self.get(Store, {});
			const record = store.records.at(thing);
			return {
				signedIn: () => self.derive([record], ([value]) => !!value.token),
				url: () => self.derive([record], ([value]) => value.url),
				startSignIn: async ({ method = "oauth" }, ctx) => {
					const person = await owner(caller, ctx);
					const signs = await ctx.get(CredentialSignIns, { person });
					return signs.start(
						{
							thing,
							flow: EVENT_FLOW,
							method,
							...(ctx.admittedOrigin ? { browserOrigin: ctx.admittedOrigin } : {}),
						},
						ctx,
					);
				},
				signIn: async ({ attempt }, ctx) => store.change({ thing, attempt, person: await owner(caller, ctx) }, ctx),
				signOut: async (_, ctx) => store.change({ thing, person: await owner(caller, ctx) }, ctx),
			};
		},
	});
}
