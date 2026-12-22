// The recording's shape and limits, which the page keeps to and the server checks again.

/** What the speech model hears: 16 kHz, one channel, 16 bits. */
export const SAMPLE_RATE = 16_000;
export const SAMPLE_BYTES = 2;

export const MAX_SECONDS = 5 * 60;

/** A second over the limit: the page stops at the first block of sound past it. */
export const MAX_BYTES = (MAX_SECONDS + 1) * SAMPLE_RATE * SAMPLE_BYTES;
