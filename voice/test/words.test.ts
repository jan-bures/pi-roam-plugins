import assert from "node:assert/strict";
import { it } from "node:test";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { accountOf, sessionOf } from "../plugin/dial.ts";
import { asMessage, cut, farewell, forSpeech, newsAfter, pieces, saidBefore, worksIn } from "../plugin/words.ts";

const text = (words: string) => ({ type: "text", text: words });
const entry = (id: number, kind: string, message: object) => ({ id, conversationId: 1, kind, model: [message] });
const view = (entries: object[], docs: object = {}) => ({ entries, docs }) as unknown as ConversationView;

const chat = view([
	entry(1, "pi.harness.input", {
		role: "user",
		content: [text('<sender kind="person" name="Eve"/>'), text("Run the **tests**")],
	}),
	entry(2, "pi.assistant", {
		role: "assistant",
		stopReason: "toolUse",
		content: [text("Running them."), { type: "toolCall" }],
	}),
	entry(3, "pi.tool-result", { role: "toolResult", content: [text("212 passed")] }),
	entry(4, "pi.assistant", { role: "assistant", stopReason: "stop", content: [text("All 212 pass.")] }),
	entry(5, "pi.assistant", { role: "assistant", stopReason: "error", content: [] }),
]);

it("tells progress from an answer and a failure, after what is known", () => {
	assert.deepEqual(newsAfter(chat, 1), [
		{ kind: "progress", text: "Running them." },
		{ kind: "answer", text: "All 212 pass." },
		{ kind: "failed", text: "" },
	]);
	assert.deepEqual(newsAfter(chat, 5), []);
	assert.equal(worksIn(chat), false);
	assert.equal(worksIn(view([], { "pi.live": { run: {} } })), true);
});

it("gives the voice the chat so far, without who sent it and what tools said", () => {
	assert.deepEqual(saidBefore(chat), [
		{ role: "user", text: "Run the tests" },
		{ role: "assistant", text: "Running them." },
		{ role: "assistant", text: "All 212 pass." },
	]);
});

it("takes out of Markdown what can't be said", () => {
	assert.equal(
		forSpeech("## Done\nSee [the file](https://x.y/z) and `a.ts`:\n\n```ts\nconst a = 1;\n```\nBye"),
		"Done\nSee the file and a.ts:\n(code, shown in the chat)\nBye",
	);
	assert.equal(forSpeech("Sizes:\n| a | b |\n|---|---|\n| 1 | 2 |\nEnd"), "Sizes:\n(a table, shown in the chat)\nEnd");
	assert.equal(forSpeech("Half:\n```\nstill open"), "Half:\n(code, shown in the chat)");
	assert.ok(cut("a".repeat(5000), 3000).length <= 3000);
});

it("splits long words into what the service takes, losing nothing", () => {
	const long = `${"Příliš žluťoučký kůň. ".repeat(60)}${"ž".repeat(700)}`;
	const all = pieces(long);
	assert.equal(all.join(""), long);
	assert.ok(all.every((piece) => Buffer.byteLength(piece) <= 500 && piece !== ""));
});

it("writes a spoken request with what it refers to", () => {
	const since = [{ role: "assistant", text: "Shall I delete it?" }] as const;
	assert.match(asMessage("Yes", since, false), /^Yes\n\nSaid on the call before that:\n> Voice: Shall I delete it\?$/);
	assert.match(asMessage("Hi", [], true), /^Hi\n\n\(By voice/);
});

it("knows a goodbye from words about one", () => {
	for (const text of [
		"Can you hang up",
		"Bye!",
		"Okay, thanks, bye.",
		"Please end the call now.",
		"Hang up the phone.",
	])
		assert.equal(farewell(text), "only", text);
	for (const text of [
		"Otherwise, I think this was a good test call and we can end it for now .. Bye",
		"Commit that and push it. Bye.",
	])
		assert.equal(farewell(text), "also", text);
	for (const text of [
		"Add a hang up button",
		"How do I say goodbye?",
		"Don't hang up",
		"Count the tests",
		"When I say bye, hang up",
	])
		assert.notEqual(farewell(text), "only", text);
	assert.equal(farewell("Don't hang up"), undefined);
	assert.equal(farewell("Add a hang up button"), undefined);
});

it("asks for a call whose work comes to this page", () => {
	const session = sessionOf([{ role: "assistant", text: "Hello" }]);
	assert.deepEqual(session.delegation, { type: "client" });
	assert.equal(session.initial_items?.[0]?.content[0]?.type, "output_text");
	const claims = Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acc" } }));
	assert.equal(accountOf(`x.${claims.toString("base64url")}.y`), "acc");
	assert.equal(accountOf("sk-something"), undefined);
});
