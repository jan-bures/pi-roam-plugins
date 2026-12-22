// The texts people read.
import { compactionPlugin } from "./plugin.ts";

export const messages = compactionPlugin.messages({
	en: {
		title: "Compaction",
		tickRead: "Read",
		tickEdit: "Edit",
		note: "Pi summarizes a long conversation so that its agent can go on: the newest part stays word for word, and you still see everything. Starting earlier uses less of your plan; starting later keeps more detail in view.",
		after: "Summarize after",
		afterHelp:
			"In the background, while the agent works on. In every session, from its next step. Models with a smaller context keep Pi's own limit.",
		tokens: (count: string) => `${count} tokens`,
		full: "Only when nearly full",
	},
});
