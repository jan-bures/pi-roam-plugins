import assert from "node:assert/strict";
import { test } from "node:test";
import { Hearing } from "../plugin/hearing.ts";

function call() {
	const sent: { id: string; text: string; since: readonly { role: string; text: string }[] }[] = [];
	return { sent, on: new Hearing((request) => sent.push(request)) };
}

test("a request cut to its last piece goes with all that was said in the turn", () => {
	const { sent, on } = call();
	on.heard("a", " Yeah,");
	on.asked("i1", "a", "that Pi agents can react");
	on.heard("a", " and events so that Pi agents can react");
	assert.equal(sent.length, 0);
	on.ended("a", "user", " Yeah, and events so that Pi agents can react");
	assert.deepEqual(sent, [{ id: "i1", text: "Yeah, and events so that Pi agents can react", since: [] }]);
	on.asked("i2", "a", "agents can react");
	assert.equal(sent.length, 1, "handed over again: nothing new");
	on.heard("b", "Next");
	on.ended("b", "user", "Next");
	on.asked("i3", "b", "Next");
	assert.deepEqual(sent[1], { id: "i3", text: "Next", since: [] }, "and what was sent is not said again");
});

test("a sentence split by a Mm-hmm is one request; an answer in between stays context", () => {
	const { sent, on } = call();
	on.ended("a", "user", "That . Last time I talked , you sent only");
	on.ended("b", "assistant", "Mm-hmm.");
	on.asked("i1", "c", "one word");
	on.ended("c", "user", "one word");
	assert.deepEqual(sent[0], { id: "i1", text: "That. Last time I talked, you sent only one word", since: [] });
	on.ended("d", "user", "Delete the old folder");
	on.ended("e", "assistant", "Do you want it gone for good?");
	on.asked("i2", "f", "Yes");
	on.ended("f", "user", "Yes");
	assert.equal(sent[1]?.text, "Yes");
	assert.deepEqual(
		sent[1]?.since.map(({ role }) => role),
		["user", "assistant"],
	);
});

test("words that are not the turn's go to the agent beside the turn's", () => {
	const { sent, on } = call();
	on.asked("i1", "a", "Delete the old folder");
	on.ended("a", "user", "yes please");
	assert.deepEqual(sent, [{ id: "i1", text: "Delete the old folder", since: [{ role: "user", text: "yes please" }] }]);
	on.ended("b", "user", "And now?");
	on.asked("i2", "b", "And now?");
	assert.deepEqual(sent[1], { id: "i2", text: "And now?", since: [] });
});

test("a turn that never ends does not hold its request", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const { sent, on } = call();
	on.heard("a", "Look at the");
	on.asked("i1", "a", "the");
	t.mock.timers.tick(2000);
	on.heard("a", " tests");
	t.mock.timers.tick(2000);
	assert.equal(sent.length, 0, "still talking");
	t.mock.timers.tick(600);
	assert.equal(sent[0]?.text, "Look at the tests");
	on.asked("i2", undefined, "Without a turn");
	assert.equal(sent[1]?.text, "Without a turn");
});
