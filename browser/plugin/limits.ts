// The browser's bounds. This plugin shares its machine with much else, so each cap is small on purpose.

/** Tabs one session may have open. */
export const MAX_TABS = 5;
/** Sessions that may have a live browser at once. */
export const MAX_SESSIONS = 3;
/** A session's browser closes after this long with nobody watching it and no agent using it. */
export const IDLE_MS = 10 * 60_000;
/**
 * The memory all of Chromium may take, in MiB, and the swap beside it. A heavy page must meet this limit, not the
 * machine's: about 8 GB are free here, Chromium itself takes some 500 MB and a big page a few hundred. Past it the
 * kernel ends the largest page, which shows as crashed.
 */
export const MEMORY_MIB = 2_560;
export const SWAP_MIB = 256;
/** How often idle browsers are looked for. */
export const SWEEP_MS = 30_000;
/** The least time between two frames of the live view: ten a second. */
export const FRAME_MS = 100;
/** The live view's JPEG quality and largest frame. */
export const FRAME_QUALITY = 60;
export const FRAME_WIDTH = 1280;
export const FRAME_HEIGHT = 1280;
/** How long a person's last click or key keeps agents from acting. */
export const HOLD_MS = 10_000;
/** How long an agent's action waits for a person to finish before it is refused. */
export const HOLD_WAIT_MS = 15_000;
/** Control a person took ends this long after the last window that could give it back closed. */
export const LEFT_MS = 60_000;
/** Console lines and failed requests kept per tab. */
export const LOG_LINES = 100;
/** The longest text a tool answers. */
export const TEXT_MAX = 30_000;
/** Picked elements kept per session, with their pictures. */
export const PICKS_MAX = 20;
