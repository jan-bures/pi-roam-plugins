// The texts people read.
import { detailsPlugin } from "./plugin.ts";

export const messages = detailsPlugin.messages({
	en: {
		details: "Details",
		toggle: "Show or hide session details",
		show: "Show details",
		hide: "Hide details",
		// Where it works.
		machineGone: "Unknown machine",
		copyFolder: "Copy folder path",
		copied: "Copied",
		copyFailed: "Couldn't copy",
		// Git.
		git: "Git",
		noBranch: "No branch",
		ahead: (count: number) => `${count} ${count === 1 ? "commit" : "commits"} ahead of the remote branch`,
		behind: (count: number) => `${count} ${count === 1 ? "commit" : "commits"} behind the remote branch`,
		changes: "Changes",
		noChanges: "No uncommitted changes",
		files: (count: number, more: boolean) => `${count}${more ? "+" : ""} ${count === 1 && !more ? "file" : "files"}`,
		openChanges: "Open changes",
		// Subagents.
		subagents: "Subagents",
		previous: "Previous",
		failed: (count: number) => `${count} failed`,
		starting: "Starting",
		thinking: "Thinking",
		compacting: "Compacting",
		working: "Working",
		stopped: "Stopped",
		archived: "Archived",
		elapsed: (seconds: number) => {
			const minutes = Math.floor(seconds / 60);
			if (minutes < 1) return `${seconds}s`;
			if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
			return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
		},
		// Context.
		context: "Context",
	},
});
