// Where a recording is cut. The model hears at most about 20 seconds well (its README measured a 66% word error rate
// for three minutes at once, 15% cut at pauses), so a long one is cut in the pauses between words, never by the clock.

import { SAMPLE_RATE } from "./limits.ts";

/** A stretch of a recording, in samples: `end` is past its last one. */
export type Span = { readonly start: number; readonly end: number };

/** The longest stretch the model gets at once. */
export const PIECE_MAX = 20 * SAMPLE_RATE;

/**
 * A pause that ends a piece already this long. Given two languages at once, the model often writes one and silently
 * drops the other's sentences, so a person who switches language after a pause gets a piece for each.
 */
const PAUSE = 0.6 * SAMPLE_RATE;
const PIECE_MIN = 3 * SAMPLE_RATE;

/** Kept around speech: the detector tends to miss a soft first or last sound. */
const MARGIN = 0.3 * SAMPLE_RATE;

/** The width a cut looks for quiet in, where someone spoke on without a pause. */
const QUIET = 0.05 * SAMPLE_RATE;

/** The stretches of `samples` to transcribe one after another, given where `speech` was heard. */
export function piecesOf(speech: readonly Span[], samples: Float32Array): Span[] {
	const pieces: { start: number; end: number }[] = [];
	for (const span of speech.flatMap((each) => shortened(each, samples))) {
		const last = pieces.at(-1);
		const paused = last !== undefined && span.start - last.end >= PAUSE && last.end - last.start >= PIECE_MIN;
		if (last !== undefined && !paused && span.end - last.start <= PIECE_MAX) last.end = span.end;
		else pieces.push({ ...span });
	}
	return pieces.map(({ start, end }, at) => {
		// At most half the pause each way, so two pieces never hear the same word.
		const before = at === 0 ? start : (start - pieces[at - 1]!.end) / 2;
		const after = at === pieces.length - 1 ? samples.length - end : (pieces[at + 1]!.start - end) / 2;
		return {
			start: start - Math.floor(Math.min(MARGIN, before)),
			end: end + Math.floor(Math.min(MARGIN, after)),
		};
	});
}

/** `span` in stretches the model can take, each cut at the quietest moment of the second half before the limit. */
function shortened(span: Span, samples: Float32Array): Span[] {
	const parts: Span[] = [];
	let { start } = span;
	while (span.end - start > PIECE_MAX) {
		const cut = quietest(samples, start + PIECE_MAX / 2, start + PIECE_MAX);
		parts.push({ start, end: cut });
		start = cut;
	}
	parts.push({ start, end: span.end });
	return parts;
}

/** The middle of the quietest moment of `samples` between `from` and `to`. */
function quietest(samples: Float32Array, from: number, to: number): number {
	let best = to - QUIET;
	let least = Number.POSITIVE_INFINITY;
	for (let at = from; at + QUIET <= to; at += QUIET / 2) {
		let energy = 0;
		for (let each = at; each < at + QUIET; each++) energy += samples[each]! ** 2;
		if (energy < least) {
			least = energy;
			best = at;
		}
	}
	return best + QUIET / 2;
}
