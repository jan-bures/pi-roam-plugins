// The webhook's route: public, for services that have no sign-in here. An unknown id and a wrong token are answered
// alike, before a body is read.

import { randomUUID } from "node:crypto";
import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import {
	Http,
	type HttpRequest,
	type HttpResponse,
	matchesHash,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { HOOK_ROUTE, secretsThing } from "./book.ts";
import { Clocks, ScheduleStore } from "./contract.server.ts";
import { HOOK_BODY_MAX, HOOK_REQUESTS_PER_MINUTE, MINUTE } from "./limits.ts";
import { schedulesPlugin } from "./plugin.ts";
import { deliveryKeys, payloadText, signatureHolds } from "./webhook.ts";

const NONE = "0".repeat(64);

const answer = (status: number, result: string): HttpResponse => ({
	kind: "json",
	status,
	value: { result },
	headers: { "Cache-Control": "no-store", ...(status === 429 ? { "Retry-After": "60" } : {}) },
});

export function serveHookRoute(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, schedulesPlugin.id("hook-route"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const clock = self.registry(Clocks);
		/** Requests in the last minute by schedule: only at right addresses, so it holds no more than there are. */
		const requests = new Map<string, number[]>();
		const tooMany = (id: string, now: number) => {
			const recent = (requests.get(id) ?? []).filter((at) => at > now - MINUTE);
			if (recent.length < HOOK_REQUESTS_PER_MINUTE) recent.push(now);
			else return true;
			requests.set(id, recent);
			return false;
		};
		const receive = async (request: HttpRequest, ctx: Parameters<typeof runtime.value.host.root>[1]) =>
			runtime.value.host.root(async (root) => {
				const { id = "", token = "" } = request.params;
				const store = await root.get(ScheduleStore, {});
				const row = await store.get({ id }, root);
				const known = row !== null && row.draft.when.kind === "webhook" && row.hookHash !== "";
				if (!matchesHash(token, known ? row.hookHash : NONE) || !known) return answer(404, "not found");
				const now = clock.value.now();
				if (tooMany(id, now)) return answer(429, "too many requests");
				const chunks: Uint8Array[] = [];
				// Past the limit this throws, which answers 413.
				for await (const chunk of request.body(HOOK_BODY_MAX)) chunks.push(chunk);
				const body = Buffer.concat(chunks);
				const signed = row.draft.when.kind === "webhook" && row.draft.when.signed;
				if (signed) {
					const holds =
						row.secretToken !== "" &&
						(await withSecret(
							await root.get(Secrets, {}),
							{ thing: await secretsThing(root), token: row.secretToken },
							(secret) =>
								signatureHolds(
									request.headers.get("x-hub-signature-256"),
									new TextDecoder().decode(secret),
									body,
								),
							root,
						));
					if (!holds) return answer(401, "bad signature");
				}
				const outcome = await store.deliver(
					{
						id,
						run: randomUUID(),
						keys: deliveryKeys(request.headers, body, signed),
						payload: payloadText(request.headers, body),
						now,
					},
					root,
				);
				switch (outcome) {
					case "accepted":
						return answer(202, "accepted");
					case "duplicate":
						return answer(200, "duplicate");
					case "limited":
						return answer(429, "too many requests");
					case "paused":
						return answer(409, "paused");
					case "gone":
						return answer(404, "not found");
				}
			}, ctx);
		self.contribute(Http, {
			routes: { [`POST ${HOOK_ROUTE}`]: { crossSite: true, handler: (request, ctx) => receive(request, ctx) } },
		});
	});
}
