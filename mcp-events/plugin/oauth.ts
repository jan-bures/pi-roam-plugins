import {
	BACKGROUND_CONTEXT,
	isLoopback,
	type JsonValue,
	type Reference,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import {
	completeMcpSignIn,
	createMcpAuthProvider,
	listenForLoopbackSignIn,
	McpAuthRequiredError,
	McpClient,
	type McpOAuthServerStore,
	type McpOAuthState,
	parseWwwAuthenticate,
	StreamableHttpTransport,
	startMcpSignIn,
	waitForLoopbackSignIn,
} from "@earendil-works/pi-roam/v1/server";
import {
	type CredentialInteraction,
	OAUTH_CALLBACK_PATH,
	type OAuthReturnHandler,
	returnPageHtml,
} from "@earendil-works/pi-roam/v1/server/auth";
import { type Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";

const identity = {
	clientName: "Pi",
	clientMetadataDocuments: {
		baseUrl: "https://pi.dev/oauth",
		listsRedirectUrl(raw: string) {
			const url = new URL(raw);
			return (
				url.protocol === "http:" && isLoopback(url) && url.pathname === "/callback" && !url.hostname.includes(":")
			);
		},
	},
};

export function newClient() {
	return new McpClient({ name: "pi-mcp-events", version: "1", protocol: "2026-07-28", connectTimeoutMs: 15000 });
}

// Even a server with public discovery can advertise a protected resource on events/list.
async function probe(url: string, signal: AbortSignal) {
	const client = newClient();
	const close = () => void client.close().catch(() => {});
	signal.throwIfAborted();
	signal.addEventListener("abort", close, { once: true });
	try {
		await client.connect(new StreamableHttpTransport({ url }));
		await client.request("events/list", {}, { signal, timeoutMs: 15000 });
	} catch (error) {
		signal.throwIfAborted();
		if (error instanceof McpAuthRequiredError) return parseWwwAuthenticate(error.wwwAuthenticate);
	} finally {
		signal.removeEventListener("abort", close);
		await client.close();
	}
	return {};
}

// Reserve the state before showing the URL. A pasted address must belong to this
// attempt; Pi's return handler checks its origin, path and response parameters.
async function browserReturn(
	receiver: OAuthReturnHandler,
	authorization: { state: string; redirectUrl: string },
	signal: AbortSignal,
	announce: () => void,
	prompt: (signal: AbortSignal) => Promise<string>,
) {
	const pending = receiver.expect(authorization, signal);
	const stop = new AbortController();
	try {
		announce();
		const pasted = prompt(AbortSignal.any([signal, stop.signal])).then((value) => {
			const url = new URL(value.trim());
			if (
				url.searchParams.get("state") !== authorization.state ||
				receiver.receive({ origin: url.origin, path: url.pathname, query: url.searchParams }) === "invalid"
			)
				throw new Error("Invalid sign-in return");
			return pending.response;
		});
		const response = await Promise.race([pending.response, pasted]);
		if (!response) throw new Error("Sign-in ended");
		return response;
	} finally {
		pending.close();
		stop.abort();
	}
}

// Nothing reaches Secrets until the person adopts their own finished attempt.
export async function authorize(
	url: string,
	interaction: CredentialInteraction,
	signal: AbortSignal,
	https?: { receiver: OAuthReturnHandler; browserOrigin: string },
): Promise<JsonValue> {
	const challenge = await probe(url, signal);
	let state: McpOAuthState | undefined;
	const store: McpOAuthServerStore = {
		load: () => structuredClone(state),
		save: (value) => {
			state = structuredClone(value);
		},
		withRefreshLock: (fn) => fn(),
	};
	const client = { ...identity, serverUrl: url, store, settings: {} };
	const target = https
		? { receiver: https.receiver, redirectUrl: new URL(OAUTH_CALLBACK_PATH, https.browserOrigin).href }
		: await listenForLoopbackSignIn({
				...client,
				renderPage: (page) => returnPageHtml(page.ok ? "received" : "failed"),
			});
	try {
		const options = { ...client, redirectUrl: target.redirectUrl, challenge, signal };
		const authorization = await startMcpSignIn(options);
		if (authorization.kind === "redirect") {
			const announce = () =>
				interaction.notify({
					type: "auth_url",
					url: authorization.authorizationUrl,
					instructions: "If the return page cannot open, copy its address and paste it here.",
				});
			const prompt = (signal: AbortSignal) =>
				interaction.prompt({
					type: "manual_code",
					message: "Paste the full return address.",
					placeholder: authorization.redirectUrl,
					signal,
				});
			if ("callback" in target) announce();
			const response =
				"receiver" in target
					? await browserReturn(target.receiver, authorization, signal, announce, prompt)
					: await waitForLoopbackSignIn({
							callback: target.callback,
							authorization,
							signal,
							promptForRedirectUrl: prompt,
						});
			await completeMcpSignIn({ ...options, authorization, response });
		}
		signal.throwIfAborted();
		if (!state?.tokens?.access_token || state.serverUrl !== url) throw new Error("Missing MCP credential");
		return state as unknown as JsonValue;
	} finally {
		if ("callback" in target) await target.callback.close();
	}
}

// A source can have many independent streams. Read through Secrets after acquiring the
// lock so another stream's rotated token is seen, even by an already-open client.
const pending = new Map<string, Promise<void>>();
export async function serialized<T>(key: string, run: () => Promise<T>): Promise<T> {
	const previous = pending.get(key);
	const turn = Promise.withResolvers<void>();
	pending.set(key, turn.promise);
	try {
		await previous;
		return await run();
	} finally {
		turn.resolve();
		if (pending.get(key) === turn.promise) pending.delete(key);
	}
}

export function provider(secrets: Reference<typeof Secrets>, thing: ThingId, url: string, token: string) {
	const store: McpOAuthServerStore = {
		load: () =>
			withSecret(
				secrets,
				{ thing, token },
				(bytes) => {
					const state = JSON.parse(new TextDecoder().decode(bytes)) as McpOAuthState;
					if (state.serverUrl !== url) throw new Error("MCP credential address mismatch");
					return state;
				},
				BACKGROUND_CONTEXT,
			),
		async save(state) {
			if (state.serverUrl !== url) throw new Error("MCP credential address mismatch");
			const value = new TextEncoder().encode(JSON.stringify(state));
			try {
				await secrets.replace({ thing, token, value }, BACKGROUND_CONTEXT);
			} finally {
				value.fill(0);
			}
		},
		withRefreshLock: (fn) => serialized(`refresh:${thing}:${token}`, fn),
	};
	return createMcpAuthProvider({ ...identity, serverUrl: url, store, settings: () => ({}), onChallenge: () => {} });
}
