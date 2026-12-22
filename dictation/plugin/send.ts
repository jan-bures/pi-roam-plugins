// A recording's way to the server and its text's way back.

import { checkValue } from "@earendil-works/pi-roam/v1";
import { Refusal } from "./contract.ts";

export type Transcript = { readonly text: string } | { readonly refused: Refusal | "offline" };

/** Sends `recording` to `url` (signed, for one use); rejects only once `signal` aborts. */
export async function transcribe(url: string, recording: Blob, signal: AbortSignal): Promise<Transcript> {
	let response: Response;
	try {
		response = await fetch(url, { method: "POST", body: recording, signal });
		// The route's own 413 has no body of ours.
		if (response.status === 413) return { refused: "tooLong" };
		const answer = (await response.json()) as { readonly text?: unknown; readonly refused?: unknown };
		if (typeof answer.text === "string") return { text: answer.text };
		return { refused: checkValue(Refusal, answer.refused) === undefined ? (answer.refused as Refusal) : "failed" };
	} catch {
		signal.throwIfAborted();
		return { refused: "offline" };
	}
}
