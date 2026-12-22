import assert from "node:assert/strict";
import { it } from "node:test";
import { WHEN_FULL } from "../plugin/contract.ts";
import { overridesFor, PI_POLICY } from "../plugin/policy.ts";

const big = { provider: "p", model: "big", contextWindow: 1_000_000 };
const small = { provider: "p", model: "small", contextWindow: 272_000 };

it("moves the background point to the chosen size, for models whose context is large enough", () => {
	const overrides = overridesFor([big, small], 400_000);
	assert.deepEqual(Object.keys(overrides), ["p/big"]);
	const starts = big.contextWindow - PI_POLICY.reserveTokens - overrides["p/big"]!.backgroundTokens;
	assert.equal(starts, 400_000);
});

it("never makes it later than Pi's own, and leaves all to Pi when asked", () => {
	assert.deepEqual(overridesFor([big], 990_000), {});
	assert.deepEqual(overridesFor([big, small], WHEN_FULL), {});
});

it("counts from the policy this Pi has", async () => {
	// Not exported by the package: read from its file, so an update that changes it fails here.
	const agent = new URL("../../node_modules/@earendil-works/pi-durable/dist/harness/agent.js", import.meta.url);
	const { DEFAULT_COMPACTION_POLICY } = await import(agent.href);
	const { reserveTokens, backgroundTokens } = DEFAULT_COMPACTION_POLICY;
	assert.deepEqual({ reserveTokens, backgroundTokens }, PI_POLICY);
});
