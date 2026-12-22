import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	defineFacet,
	EpochMs,
	epochNow,
	invalid,
	type JsonValue,
	type Model,
	method,
	nul,
	obj,
	PluginError,
	type Schema,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelCatalog,
	ModelId,
	type ModelInfo,
	type ModelProviderInfo,
	ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	CheckSchedule,
	ModelDefinitions,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { MAC_STUDIO_NAME, MAC_STUDIO_PROVIDER, MacStudioModels } from "./contract.ts";
import { messages } from "./messages.ts";
import { macStudioPlugin } from "./plugin.ts";

const REFRESH_MS = 15 * 60_000;
const RETRY_MS = 5 * 60_000;
const FETCH_TIMEOUT_MS = 10_000;
const AUTH_PATH = join(homedir(), ".pi", "agent", "auth.json");
const MODELS_PATH = join(homedir(), ".pi", "agent", "models.json");

const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } as const;
const BASE_COMPAT = {
	supportsDeveloperRole: false,
	supportsStore: false,
	supportsStrictMode: false,
	maxTokensField: "max_tokens" as const,
};

type MacModel = Model<"openai-completions">;

const CatalogDoc = macStudioPlugin.document("catalog", {
	schema: obj({
		// A document holds JSON, which `unknown()` alone doesn't say.
		models: arr(unknown() as Schema<JsonValue>),
		checkedAt: union([EpochMs, nul()]),
	}),
	version: 1,
	persist: true,
	checkpointWhen: () => true,
	initial: () => ({ models: [], checkedAt: null }),
});

const PromptCacheValue = macStudioPlugin.thingValue(MacStudioModels, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

const MacStudioCatalog = macStudioPlugin.local("catalog", {
	version: 1,
	params: {},
	members: {
		rows: ModelRows,
		refreshedAt: ModelsRefreshedAt,
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({}), nul()),
	},
});

const LISTED: ModelCatalog = { kind: "listed" };

/** The gateway's address, where the terminal Pi keeps it: `providers.mac.baseUrl` in models.json. */
async function readBaseUrl(): Promise<string> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(await readFile(MODELS_PATH, "utf8"));
	} catch {
		parsed = undefined;
	}
	const baseUrl = asRecord(asRecord(asRecord(parsed)?.providers)?.mac)?.baseUrl;
	if (typeof baseUrl !== "string" || !/^https?:$/.test(URL.parse(baseUrl)?.protocol ?? "")) {
		throw new PluginError(macStudioPlugin.id("missing-address"), `No providers.mac.baseUrl in ${MODELS_PATH}`, {
			message: messages.message("statusNeedsAddress"),
		});
	}
	return baseUrl.replace(/\/+$/, "");
}

async function readMacApiKey(): Promise<string> {
	let raw: string;
	try {
		raw = await readFile(AUTH_PATH, "utf8");
	} catch {
		throw new PluginError(macStudioPlugin.id("missing-key"), `Could not read ${AUTH_PATH}`, {
			message: messages.message("statusNeedsKey"),
		});
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new PluginError(macStudioPlugin.id("invalid-auth"), `Invalid JSON in ${AUTH_PATH}`, {
			message: messages.message("statusNeedsKey"),
		});
	}
	const mac = parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>).mac : undefined;
	const key = mac !== null && typeof mac === "object" ? (mac as Record<string, unknown>).key : undefined;
	if (typeof key !== "string" || key.trim() === "") {
		throw new PluginError(macStudioPlugin.id("missing-key"), `Missing mac.key in ${AUTH_PATH}`, {
			message: messages.message("statusNeedsKey"),
		});
	}
	return key.trim();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function positiveInt(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function projectModel(raw: unknown, baseUrl: string): MacModel | undefined {
	const row = asRecord(raw);
	if (row === undefined) return undefined;
	const id = typeof row.id === "string" ? row.id.trim() : "";
	if (id === "") return undefined;

	const pi = asRecord(row.pi);
	const name = typeof row.name === "string" && row.name.trim() !== "" ? row.name.trim() : id;
	const reasoning = Boolean(pi?.reasoning);
	const rawInput = Array.isArray(pi?.input) ? pi.input : ["text"];
	const input: ("text" | "image")[] = rawInput.includes("image") ? ["text", "image"] : ["text"];
	const contextWindow =
		positiveInt(pi?.contextWindow) ?? positiveInt(row.context_length) ?? positiveInt(row.max_model_len) ?? 131072;
	const maxTokens =
		positiveInt(pi?.maxTokens) ??
		positiveInt(row.max_output_tokens) ??
		positiveInt(row.max_completion_tokens) ??
		16384;

	const compat: Record<string, unknown> = { ...BASE_COMPAT };
	const rawCompat = asRecord(pi?.compat);
	if (rawCompat !== undefined) Object.assign(compat, rawCompat);
	if (reasoning && compat.supportsReasoningEffort === undefined) {
		compat.supportsReasoningEffort = true;
	}

	const model: Record<string, unknown> = {
		id,
		name,
		api: "openai-completions",
		provider: MAC_STUDIO_PROVIDER,
		baseUrl,
		reasoning,
		input,
		cost: { ...ZERO_COST },
		contextWindow,
		maxTokens,
		compat,
	};
	const thinkingLevelMap = asRecord(pi?.thinkingLevelMap);
	if (thinkingLevelMap !== undefined) model.thinkingLevelMap = thinkingLevelMap;
	return model as unknown as MacModel;
}

async function fetchGatewayModels(signal?: AbortSignal): Promise<MacModel[]> {
	const [apiKey, baseUrl] = await Promise.all([readMacApiKey(), readBaseUrl()]);
	const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
	let response: Response;
	try {
		response = await fetch(`${baseUrl}/models`, {
			headers: { authorization: `Bearer ${apiKey}` },
			signal: combined,
		});
	} catch (error) {
		throw new PluginError(
			macStudioPlugin.id("fetch-failed"),
			`Mac Studio gateway request failed: ${error instanceof Error ? error.message : String(error)}`,
			{ message: messages.message("refreshFailed") },
		);
	}
	if (!response.ok) {
		throw new PluginError(macStudioPlugin.id("http-error"), `Mac Studio gateway answered HTTP ${response.status}`, {
			message: messages.message("refreshFailed"),
		});
	}
	const body = asRecord(await response.json());
	const data = Array.isArray(body?.data) ? body.data : [];
	const models: MacModel[] = [];
	for (const entry of data) {
		const projected = projectModel(entry, baseUrl);
		if (projected !== undefined) models.push(projected);
	}
	if (models.length === 0) {
		throw new PluginError(macStudioPlugin.id("empty-catalog"), "Mac Studio gateway returned no usable models", {
			message: messages.message("refreshFailed"),
		});
	}
	return models;
}

function storedModels(raw: readonly unknown[]): MacModel[] {
	const out: MacModel[] = [];
	for (const item of raw) {
		const rec = asRecord(item);
		if (rec !== undefined && typeof rec.id === "string" && rec.id !== "") {
			out.push(rec as unknown as MacModel);
		}
	}
	return out;
}

export default defineFacet((host, self) => {
	host.serve(MacStudioCatalog, (_params, objSelf) => {
		const doc = objSelf.document(CatalogDoc);
		const schedule = new CheckSchedule();
		let inFlight: Promise<void> | undefined;

		const runRefresh = (ctx: Context): Promise<void> => {
			if (inFlight !== undefined) return inFlight;
			const work = (async () => {
				try {
					const models = await fetchGatewayModels(ctx.abortSignal);
					const now = epochNow();
					const serialized = models.map((m) => modelDefinition(m));
					await doc.change((draft) => {
						draft.models = serialized;
						draft.checkedAt = now;
					}, BACKGROUND_CONTEXT);
					schedule.dueIn(REFRESH_MS);
				} catch (error) {
					schedule.dueIn(RETRY_MS);
					throw error;
				}
			})();
			inFlight = work;
			work.finally(() => {
				if (inFlight === work) inFlight = undefined;
			});
			return work;
		};

		objSelf.onLive(async (ctx) => {
			const checkedAt = doc.value.checkedAt;
			if (checkedAt === null || doc.value.models.length === 0) {
				schedule.dueAt(0);
			} else {
				schedule.dueAt(checkedAt + REFRESH_MS);
			}
			await schedule.run(async (runCtx) => {
				try {
					await runRefresh(runCtx);
				} catch {
					// Keep cached models when Mac Studio is asleep/offline; CheckSchedule retries in RETRY_MS.
				}
			}, ctx);
		});

		const infos = objSelf.derive([doc], ([state]): ModelInfo[] =>
			storedModels(state.models).map((m) => modelInfo(m)),
		);

		return {
			rows: modelRows(objSelf, infos),
			refreshedAt: objSelf.derive(
				[doc],
				([state]): ModelsRefreshedAt =>
					state.checkedAt === null ? { kind: "never" } : { kind: "refreshed", at: state.checkedAt },
			),
			definition: async ({ model }) => {
				const found = storedModels(doc.value.models).find((m) => m.id === model);
				return found === undefined ? null : modelDefinition(found);
			},
			refresh: async (_args, ctx) => {
				await runRefresh(ctx);
				return null;
			},
		};
	});

	thingServer(host, MacStudioModels, {
		values: [PromptCacheValue],
		implement: ({ thing, self: thingSelf }) => {
			const catalog = thingSelf.get(MacStudioCatalog, {});
			const promptCache = PromptCacheValue.at(thingSelf, thing);
			return {
				info: thingSelf.derive(
					[catalog.refreshedAt],
					(): ModelProviderInfo => ({
						providerType: MAC_STUDIO_PROVIDER,
						providerName: MAC_STUDIO_NAME,
						method: "api_key",
						status: "signedIn",
						catalog: LISTED,
					}),
				),
				models: thingSelf.list("models", catalog.rows).value,
				authorize: async () => ({
					auth: { apiKey: await readMacApiKey(), baseUrl: await readBaseUrl() },
					source: "API key",
				}),
				signInAgain: async () => {
					throw invalid("args", "mac-studio: API key is read from ~/.pi/agent/auth.json", {
						message: messages.message("signInHint"),
					});
				},
				modelsRefreshedAt: thingSelf.derive([catalog.refreshedAt], ([at]) => at),
				refreshModels: (_args, ctx) => catalog.refresh({}, ctx),
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
	});

	self.contribute(ModelDefinitions, [
		{
			kind: MacStudioModels.name,
			definition: async (_provider, model, ctx) => {
				const catalog = await ctx.get(MacStudioCatalog, {});
				return ((await catalog.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
			},
		},
	]);
});
