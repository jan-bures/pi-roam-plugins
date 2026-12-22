// The one request to OpenAI: its voice service for ChatGPT sign-ins, which its Codex apps use. It is not documented for
// others, so it may change or refuse without notice; everything about it is in this file.
//
// It is asked as Pi, by the names Pi gives itself in its own model requests, and never as another app.

import type { Refusal, Said } from "./contract.ts";
import { VOICE_PROMPT } from "./prompt.ts";

const ADDRESS = "https://chatgpt.com/backend-api/codex/realtime/calls?intent=quicksilver&architecture=avas";
const MODEL = "gpt-live-1.2";
const TIMEOUT_MS = 20_000;

export type Dialled = { readonly answer: string } | { readonly refused: Refusal; readonly detail: string };

export async function dial(token: string, offer: string, before: readonly Said[]): Promise<Dialled> {
	const account = accountOf(token);
	if (account === undefined) return { refused: "noPlan", detail: "the sign-in names no ChatGPT account" };
	let response: Response;
	let body: string;
	try {
		response = await fetch(ADDRESS, {
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"chatgpt-account-id": account,
				"content-type": "application/json",
				"openai-alpha": "quicksilver=v2",
				originator: "pi",
				"user-agent": "pi-roam",
			},
			body: JSON.stringify({ sdp: offer, session: sessionOf(before) }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		body = await response.text();
	} catch (error) {
		return { refused: "unreachable", detail: String(error) };
	}
	if (response.ok && body.startsWith("v=")) return { answer: body };
	const detail = `${response.status} ${body.slice(0, 300)}`;
	if (response.status === 401) return { refused: "signInAgain", detail };
	if (response.status === 429) return { refused: "planLimit", detail };
	return { refused: response.status >= 500 ? "unreachable" : "refused", detail };
}

export function sessionOf(before: readonly Said[]) {
	return {
		model: MODEL,
		instructions: VOICE_PROMPT,
		// What needs work comes to the page, which hands it to the session's agent.
		delegation: { type: "client" },
		...(before.length === 0
			? {}
			: {
					initial_items: before.map(({ role, text }) => ({
						type: "message",
						role,
						content: [{ type: role === "user" ? "input_text" : "output_text", text }],
					})),
				}),
	};
}

/** The ChatGPT account a sign-in's token (a JWT) is for. */
export function accountOf(token: string): string | undefined {
	try {
		const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
		const account = claims["https://api.openai.com/auth"]?.chatgpt_account_id;
		return typeof account === "string" && account !== "" ? account : undefined;
	} catch {
		return undefined;
	}
}
