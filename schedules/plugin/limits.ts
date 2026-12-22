// The bounds that keep schedules from running away, and how long things are kept.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How late a missed run may still start. A 9:00 check is of use to someone who turns the machine on after lunch, and
 * of none the next day, when the next one is due anyway.
 */
export const CATCH_UP_MS = 6 * HOUR;

/** Later than this counts as missed while the server was down, not as the timer's own delay. */
export const LATE_MS = 2 * MINUTE;

export const MAX_PER_PERSON = 100;

/**
 * Agents: a session a schedule starts has an agent, which could make schedules of its own. So the sessions share a
 * total, and a number of starts an hour.
 */
export const MAX_PER_SESSION = 10;
export const MAX_BY_AGENTS = 30;
export const AGENT_STARTS_PER_HOUR = 30;

/** A run not seen ending within this no longer holds up the next one. */
export const MAX_RUN_MS = DAY;

/** How often delivering a run's prompt is tried before it counts as failed. */
export const MAX_TRIES = 3;

/** How many runs start at once: each may start a session's worker process. */
export const STARTS_AT_ONCE = 2;

/** Runs kept per schedule. */
export const RUNS_KEPT = 20;

export const HOOK_PER_MINUTE = 10;
export const HOOK_PER_HOUR = 60;
/** Requests at a right address, signed or not, before any body is read. */
export const HOOK_REQUESTS_PER_MINUTE = 60;
export const HOOK_BODY_MAX = 256 * 1024;
/** How much of a body the agent is shown, in characters. */
export const HOOK_SHOWN_MAX = 32_000;
/** How long a delivery is remembered, so that it runs once. */
export const HOOK_REMEMBERED_MS = 7 * DAY;
export { HOUR, MINUTE };
