import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

test("agent can inspect event sources and subscriptions in code mode", async () => {
	const path = fileURLToPath(new URL("../plugin/", import.meta.url));
	const server = await testServer({ plugins: [path, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(server, { plugins: [path] }, context);
		try {
			const code = `return [await tools.local__mcp_events__tools__sources({}),await tools.local__mcp_events__tools__list({})]`;
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("Ready.")]),
			]);
			assert.equal((await h.ask("What is available?", context)).status, "done");
			const result = h.results().at(-1)!.text;
			assert.match(result, /"sources":\s*\[\]/);
			assert.match(result, /"subscriptions":\s*\[\]/);
		} finally {
			await h.close(context);
		}
	} finally {
		await server.close(context);
	}
});
