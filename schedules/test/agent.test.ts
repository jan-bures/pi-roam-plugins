// "Do this every morning": the tools as an agent's script calls them.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { type TestHarness, type TestServer, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import * as w from "./world.ts";

const { context } = w;
let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	w.setClock(Date.now());
	t = await testServer({ plugins: w.PLUGINS }, context);
	h = await testHarness(t, { plugins: [w.PLUGINS[0]!] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const TOOLS = "tools.local__schedules__tools__";

async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	return h.results().at(-1)!.text;
}

it("makes, lists, changes, pauses and deletes a schedule", async () => {
	const said = await script(`
		const made = await ${TOOLS}create({
			name: "Check CI", prompt: "Say whether CI is green.", zone: "Europe/Prague",
			when: { time: "09:00", days: "weekdays" },
		});
		const changed = await ${TOOLS}update({ id: made.id, when: { every: 60 }, paused: true });
		const { schedules } = await ${TOOLS}list({});
		await ${TOOLS}delete({ id: made.id });
		const none = await ${TOOLS}list({});
		return { made, changed, count: schedules.length, after: none.schedules.length };
	`);
	const { made, changed, count, after } = JSON.parse(said.slice(said.indexOf("{"), said.lastIndexOf("}") + 1));
	assert.deepEqual(made.when, { kind: "weekly", time: "09:00", days: [1, 2, 3, 4, 5] });
	assert.match(made.next, /T09:00$/);
	assert.equal(made.runsIn, "this session");
	assert.deepEqual(
		[changed.when, changed.paused, changed.prompt],
		[{ kind: "every", minutes: 60 }, true, made.prompt],
	);
	assert.deepEqual([count, after], [1, 0]);
});

it("says why it refuses", async () => {
	const ask = (when: string, rest = "") =>
		script(`return await ${TOOLS}create({ name: "X", prompt: "Y", when: ${when}${rest} });`);
	assert.match(await ask('{ cron: "*/5 * * * *" }'), /at least 15 minutes apart/);
	assert.match(await ask('{ time: "09:00" }', ', zone: "Mars/Olympus"'), /no such time zone/);
	assert.match(await ask('{ at: "2020-01-01T09:00" }'), /passed/);
	assert.match(await ask("{ in: 120 }", ', workspace: "nowhere"'), /may not make sessions/);
});
