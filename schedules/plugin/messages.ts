// The texts people read.
import type { RunNote, RunState } from "./contract.ts";
import { schedulesPlugin } from "./plugin.ts";
import type { WhenProblem } from "./when.ts";

const plural = (count: number, word: string) => (count === 1 ? word : `${count} ${word}s`);

const STATES: Record<RunState, string> = {
	starting: "Starting",
	running: "Running",
	waiting: "Waiting for you",
	done: "Finished",
	failed: "Failed",
	skipped: "Skipped",
	refused: "Refused",
	missed: "Missed",
};

const NOTES: Record<RunNote, string> = {
	"": "",
	busy: "the run before was still going",
	budget: "agents' schedules started too many runs that hour",
	place: "its maker may no longer make sessions there",
	send: "its maker may no longer write to that session, or it is archived",
	own: "the session whose agent made it is archived",
	error: "",
	stale: "the server came back too late",
	gone: "its session or schedule was deleted",
	long: "no end after a day",
};

const PROBLEMS: Record<WhenProblem, (least: number) => string> = {
	zone: () => "No such time zone. Use a name like Europe/Prague.",
	past: () => "That time has passed. Choose a later one.",
	often: (least) => `Runs must be at least ${least} minutes apart.`,
	time: () => "Give the time as HH:MM, for example 09:00.",
	days: () => "Choose at least one day.",
	cron: () => "That is not a cron line. It needs five fields, for example 0 9 * * 1-5.",
	never: () => "That date never comes.",
};

export const messages = schedulesPlugin.messages({
	en: {
		title: "Schedules",
		tickRead: "See",
		inSessionHere: "In this session",
		thisSession: "This session",
		today: (time: string) => `today ${time}`,
		tomorrow: (time: string) => `tomorrow ${time}`,
		short: (what: "paused" | "refused" | "done" | "webhook") =>
			({ paused: "paused", refused: "refused", done: "done", webhook: "on webhook" })[what],
		intro: "Start an agent at a time, again and again, or when a webhook arrives.",
		new: "New schedule",
		empty: "No schedules yet",
		emptyText: "Make one here, or ask an agent: “every weekday at 9, check CI”.",
		back: "All schedules",
		edit: "Edit",
		editOf: (name: string) => `Edit ${name}`,
		run: "Run now",
		runOf: (name: string) => `Run ${name} now`,
		remove: "Delete",
		removeOf: (name: string) => `Delete ${name}`,
		removeTitle: (name: string) => `Delete “${name}”?`,
		removeText: "It won't run again. Sessions it started stay.",
		active: (name: string) => `${name} is on`,
		once: (at: string) => `Once, ${at}`,
		everyMinutes: (count: number) => `Every ${plural(count, "minute")}`,
		everyHours: (count: number) => `Every ${plural(count, "hour")}`,
		everyDays: (count: number) => `Every ${plural(count, "day")}`,
		daily: (time: string) => `Every day at ${time}`,
		weekdays: (time: string) => `Every weekday at ${time}`,
		weekly: (days: string, time: string) => `${days} at ${time}`,
		cronOf: (line: string) => `Cron ${line}`,
		onWebhook: "When a webhook arrives",
		onSignedWebhook: "When a signed webhook arrives",
		next: (at: string) => `Next: ${at}`,
		paused: "Paused",
		finished: "Done, no more runs",
		stopped: "Paused: its last run was refused",
		waitsForHook: "Waits for a webhook",
		inPlace: (place: string) => `New session in ${place}`,
		inSession: (session: string) => `In session ${session}`,
		hidden: "a place you can't see",
		byPerson: (name: string) => `Made by ${name}`,
		byAgent: (session: string) => `Made by the agent of ${session}`,
		aSession: "another session",
		last: "Last run",
		never: "Not run yet",
		runLine: (state: RunState, at: string) => `${STATES[state]}, ${at}`,
		runNote: (note: RunNote, detail: string) => (note === "error" ? detail : NOTES[note]),
		late: "late, after the server was down",
		byHand: "by hand",
		openSession: "Open session",
		openSessionOf: (at: string) => `Open the session of ${at}`,
		history: "Earlier runs",
		loading: "Loading…",
		notAvailable: "Schedules are not available right now.",
		gone: "This schedule is gone, or you can't edit it.",

		name: "Name",
		namePlaceholder: "Check CI",
		prompt: "What should the agent do?",
		promptPlaceholder: "Check the CI runs of the last day and say what failed and why.",
		when: "When",
		kindOnce: "Once",
		kindEvery: "Every few minutes, hours or days",
		kindWeekly: "At a time on chosen days",
		kindCron: "Cron line",
		kindWebhook: "When a webhook arrives",
		dateTime: "Date and time",
		count: "Every",
		unit: "Unit",
		minutes: "Minutes",
		hours: "Hours",
		days: "Days",
		time: "Time",
		onDays: "On these days",
		cronLine: "Cron line",
		cronHelp: "Minute, hour, day of month, month, day of week. 0 9 * * 1-5 is every weekday at 9.",
		zone: "Time zone",
		signed: "Check signatures",
		signedHelp:
			"For services that sign requests as GitHub does (x-hub-signature-256). You get a secret to give them.",
		where: "Where",
		whereNew: "A new session each run",
		whereSession: "One session",
		place: "Place",
		session: "Session",
		choose: "Choose…",
		pickPlace: "Choose a place",
		pickSession: "Choose a session",
		noProject: "No project",
		modelNote: "The model and the folder are the place's session defaults.",
		sessionNote:
			"A run waits for the session's current work. It is skipped if this schedule's last run is still going.",
		save: "Save",
		make: "Make schedule",
		cancel: "Cancel",
		missing: "Give it a name, a task and a place.",
		nextPreview: (at: string) => `First run: ${at}`,

		hookTitle: "Webhook address",
		hookOnce: "Copy it now: it is shown only this once. Anyone who has it can start this schedule.",
		hookAddress: "Address",
		hookSecret: "Signing secret",
		hookType: "Send a POST with JSON (content type application/json).",
		hookReach:
			"Outside services can't reach this address while your Pi is only on your private network. To let one in, open just this one path to the internet, not the whole Pi.",
		copy: "Copy",
		copied: "Copied",
		copyFailed: "Could not copy",
		close: "Close",
		rotate: "New address",
		rotateOf: (name: string) => `New webhook address for ${name}`,
		rotateTitle: "Make a new address?",
		rotateText: "The old address and its secret stop working at once.",

		noSchedule: "There is no such schedule.",
		notYours: "Only its maker can change or run it. You can pause or delete it.",
		tooMany: "There are too many schedules. Delete one first.",
		noHookRun: "A webhook schedule runs when its request arrives.",
		notStarted: (why: "busy" | "budget" | "gone") =>
			why === "busy"
				? "Its last run is still going."
				: why === "budget"
					? "Agents' schedules started too many runs this hour. Try later."
					: "There is no such schedule.",
		whenProblem: (problem: WhenProblem, least: number) => PROBLEMS[problem](least),
		refused: (why: "place" | "send" | "own") =>
			why === "place"
				? "You can't make sessions there."
				: why === "send"
					? "You can't write to that session, or it is archived."
					: "An agent's schedule runs in new sessions or in its own session only.",

		kindTitle: "Schedule tools",
		toolsNote:
			"Agents can make schedules when you ask: “do this every morning”. You see them all on the Schedules page.",
		toolsHidden: "Disabled here: agents here and below can't make schedules. Schedules made already go on.",
		toolList: "See their schedules",
		toolCreate: "Make a schedule",
		toolUpdate: "Change or pause a schedule",
		toolDelete: "Delete a schedule",
		toolRun: "Run a schedule now",
	},
});
