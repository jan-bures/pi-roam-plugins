import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { CredentialSignIn } from "@earendil-works/pi-roam/v1/auth";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { OAUTH_CALLBACK_PATH, type OAuthReturn } from "@earendil-works/pi-roam/v1/server/auth";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { authorize } from "../plugin/oauth.ts";
import { EventSourceKind, validatedUrl } from "../plugin/source.ts";
import { connect } from "../plugin/sources.ts";

test("requires a secure server address, without credentials or URL parameters", () => {
	assert.equal(validatedUrl("https://Example.org"), "https://example.org/");
	for (const value of [
		"not a URL",
		"http://example.org",
		"https://person@example.org",
		"https://example.org?token=no",
		"https://example.org#fragment",
		"file:///example",
	])
		assert.equal(validatedUrl(value), undefined);
});

test("owner-only source: sign in, connect, replace credentials and disconnect", async (t) => {
	let origin = "",
		grant = 0;
	const api = createServer(async (req, res) => {
		let body = "";
		for await (const part of req) body += part;
		res.setHeader("content-type", "application/json");
		const send = (data: unknown) => res.end(JSON.stringify(data));
		if (req.url?.startsWith("/.well-known/oauth-protected-resource"))
			return send({ resource: `${origin}/mcp`, authorization_servers: [origin] });
		if (req.url?.startsWith("/.well-known/oauth-authorization-server"))
			return send({
				issuer: origin,
				authorization_endpoint: `${origin}/auth`,
				token_endpoint: `${origin}/token`,
				registration_endpoint: `${origin}/register`,
				response_types_supported: ["code"],
				code_challenge_methods_supported: ["S256"],
			});
		if (req.url === "/register") {
			res.statusCode = 201;
			return send({ ...JSON.parse(body), client_id: "example" });
		}
		if (req.url === "/token") {
			const refresh = new URLSearchParams(body).get("refresh_token");
			if (refresh) assert.equal(refresh, `refresh-${grant}`);
			return send({
				token_type: "Bearer",
				access_token: `grant-${++grant}`,
				refresh_token: `refresh-${grant}`,
				expires_in: refresh ? 3600 : 1,
			});
		}
		if (req.url === "/mcp") {
			if (!grant || req.headers.authorization !== `Bearer grant-${grant}`) {
				res.writeHead(401, {
					"WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
				});
				return send({});
			}
			const { id } = JSON.parse(body);
			return send({
				id,
				jsonrpc: "2.0",
				result: { supportedVersions: ["2026-07-28"], capabilities: { events: {} } },
			});
		}
		res.statusCode = 404;
		send({});
	});
	api.listen(0, "localhost");
	await once(api, "listening");
	t.after(() => {
		api.close();
		api.closeAllConnections();
	});
	const address = api.address();
	assert.ok(address && typeof address !== "string");
	origin = `http://localhost:${address.port}`;
	const url = `${origin}/mcp`;
	const server = await testServer({ plugins: [fileURLToPath(new URL("../plugin/", import.meta.url))] }, context);
	t.after(() => server.close(context));
	const admin = await owner(server, context);
	const workspace = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const other = await person(server, { name: "Other" }, context);
	const make = (who: typeof admin) =>
		server.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					EventSourceKind,
					{ workspace, name: "Example", input: { url }, by: { kind: "person", person: who.person } },
					ctx,
				),
			context,
		);
	await assert.rejects(make(other));
	const { thing } = await make(admin);
	const page = await server.client(admin, context);
	await page.root(async (ctx) => {
		const edit = withTicks(await ctx.get(EventSourceKind.contract, { thing, workspace }), "edit")!;
		const flow = await ctx.get(CredentialSignIn, {});
		const login = async () => {
			const attempt = await edit.startSignIn({}, ctx);
			const asked = await until(
				flow.attempt,
				(x) => x?.status === "ended" || (x?.status === "working" && !!x.prompt),
				within("waiting for callback", ctx),
			);
			assert.ok(asked?.status === "working" && asked.prompt, JSON.stringify(asked));
			const notice = asked.notices.find((n) => n.type === "auth_url");
			assert.ok(notice);
			const params = new URL(notice.url).searchParams;
			const callback = new URL(params.get("redirect_uri")!);
			callback.searchParams.set("state", params.get("state")!);
			callback.searchParams.set("code", "fake");
			await flow.answer({ prompt: asked.prompt.prompt, value: String(callback) }, ctx);
			const done = await until(flow.attempt, (x) => x?.status !== "working", within("finishing", ctx));
			assert.equal(done?.status, "done", JSON.stringify(done));
			await edit.signIn({ attempt }, ctx);
			await until(edit.signedIn, (x) => x, within("signed in", ctx));
			await assert.rejects(edit.signIn({ attempt }, ctx));
		};
		await login();
		await server.host.root(async (root) => {
			for (const action of [login, async () => edit.signOut({}, ctx)]) {
				const clients = await Promise.all([connect(thing, root), connect(thing, root)]);
				const closed = Promise.all(
					clients.map((client) => new Promise<void>((resolve) => client.onClose(resolve))),
				);
				await action();
				await closed;
			}
			await assert.rejects(connect(thing, root));
		}, context);
	}, context);
	assert.equal(grant, 4); // One login and one shared refresh per pair of clients.

	// Simulate Auth delivering a return for an admitted HTTPS page without any paste.
	const browserOrigin = "https://pi.example.org";
	const pending = Promise.withResolvers<OAuthReturn>();
	const signal = AbortSignal.timeout(6000);
	let expected = "",
		closed = false;
	const state = await authorize(
		url,
		{
			signal,
			notify(event) {
				if (event.type !== "auth_url") return;
				const params = new URL(event.url).searchParams;
				assert.equal(params.get("redirect_uri"), new URL(OAUTH_CALLBACK_PATH, browserOrigin).href);
				assert.ok(expected);
				assert.equal(params.get("state"), expected);
				pending.resolve({ state: expected, code: "fake" });
			},
			prompt: async () => new Promise<string>(() => {}),
		},
		signal,
		{
			browserOrigin,
			receiver: {
				expect(request) {
					expected = request.state;
					return {
						response: pending.promise,
						close() {
							closed = true;
						},
					};
				},
				receive() {
					throw new Error("No paste expected");
				},
			},
		},
	);
	assert.ok(state && closed);
	assert.equal(grant, 5);
});
