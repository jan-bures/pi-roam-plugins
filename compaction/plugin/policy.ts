// What Pi's run settings must say for a conversation to be summarized from a chosen size.
//
// Pi (Durable) has two points, both counted from the end of a model's context: near the end it stops to summarize, and
// some way before that it starts a summary in the background. Only the second is moved, so an agent isn't held up, and
// the first stays as the safety net it is.

import { WHEN_FULL } from "./contract.ts";

/** Pi's own policy (Durable's `DEFAULT_COMPACTION_POLICY`), which its packages don't export; a test compares them. */
export const PI_POLICY = { reserveTokens: 16_384, backgroundTokens: 32_768 } as const;

export type SizedModel = { readonly provider: string; readonly model: string; readonly contextWindow: number };

/**
 * The background point of each of `models` that starts later than `after` by itself, as `modelOverrides` takes them;
 * none for one whose context is too small for that.
 */
export function overridesFor(
	models: readonly SizedModel[],
	after: number,
): Record<string, { backgroundTokens: number }> {
	if (after === WHEN_FULL) return {};
	return Object.fromEntries(
		models.flatMap(({ provider, model, contextWindow }) => {
			const backgroundTokens = contextWindow - PI_POLICY.reserveTokens - after;
			return backgroundTokens > PI_POLICY.backgroundTokens ? [[`${provider}/${model}`, { backgroundTokens }]] : [];
		}),
	);
}
