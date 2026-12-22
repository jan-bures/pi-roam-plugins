// The engine's own process with the real model: what it hears, how it ends, and what it costs (printed).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Engine, EngineFailure } from "../plugin/engine.ts";
import { SAMPLE_RATE } from "../plugin/limits.ts";
import { type ModelFiles, modelIn } from "../plugin/model-files.ts";
import { joined, MODEL_FOLDER, MODEL_SKIP, samplesOf, silence, wavOf } from "./sound.ts";

const ENTRY = fileURLToPath(new URL("../plugin/engine-child.ts", import.meta.url));
const HEARD = {
	en: /ask not what your country can do for you/i,
	de: /alles hat ein ende, nur die wurst hat zwei/i,
	es: /no preguntes qu. puede hacer tu pa.s por ti/i,
	fr: /ne vous demandez pas ce que votre pays peut faire pour vous/i,
};

describe("the speech engine", { skip: MODEL_SKIP }, () => {
	const engine = new Engine(ENTRY);
	after(() => engine.stop());
	const files = async (): Promise<ModelFiles> => (await modelIn(MODEL_FOLDER))!;

	it("hears each language without being told it", async (t) => {
		const from = performance.now();
		assert.equal(await engine.transcribe(await files(), joined(silence(1)), undefined), "", "silence has no words");
		t.diagnostic(`start and load: ${Math.round(performance.now() - from)} ms, ${memoryOf(engine.pid!)}`);
		for (const [language, words] of Object.entries(HEARD)) {
			const sound = joined(samplesOf(wavOf(language)));
			const began = performance.now();
			const text = await engine.transcribe(await files(), sound, undefined);
			t.diagnostic(
				`${language}: ${(sound.length / 2 / SAMPLE_RATE).toFixed(1)} s in ${Math.round(performance.now() - began)} ms: ${text}`,
			);
			assert.match(text, words);
		}
	});

	it("hears all of a long recording that switches language", async (t) => {
		const parts = [samplesOf(wavOf("en")), silence(0.7), samplesOf(wavOf("fr")), silence(0.8)];
		const rounds = 12;
		const sound = joined(...Array.from({ length: rounds }, () => parts).flat());
		const began = performance.now();
		const text = await engine.transcribe(await files(), sound, undefined);
		const seconds = sound.length / 2 / SAMPLE_RATE;
		const took = (performance.now() - began) / 1000;
		t.diagnostic(`${seconds.toFixed(0)} s in ${took.toFixed(1)} s, ${memoryOf(engine.pid!)}`);
		assert.equal(text.match(/ask what you can do for your country/gi)?.length, rounds, text);
		assert.equal(text.match(/demandez-vous/gi)?.length, rounds, text);
	});

	it("hears a very quiet recording", async () => {
		const quiet = samplesOf(wavOf("en")).map((sample) => sample / 40);
		assert.match(await engine.transcribe(await files(), joined(quiet), undefined), HEARD.en);
	});

	it("drops a recording its sender gave up, and goes on", async () => {
		const gone = new AbortController();
		const first = engine.transcribe(await files(), joined(samplesOf(wavOf("en"))), undefined);
		const second = engine.transcribe(await files(), joined(samplesOf(wavOf("de"))), gone.signal);
		gone.abort();
		assert.match(await first, HEARD.en);
		await assert.rejects(second, { name: "AbortError" });
		assert.match(await engine.transcribe(await files(), joined(samplesOf(wavOf("de"))), undefined), HEARD.de);
	});

	it("fails one recording when its process dies, and starts another for the next", async () => {
		const lost = engine.transcribe(await files(), joined(samplesOf(wavOf("en"))), undefined);
		setTimeout(() => process.kill(engine.pid!, "SIGKILL"), 50);
		await assert.rejects(lost, EngineFailure);
		assert.match(await engine.transcribe(await files(), joined(samplesOf(wavOf("en"))), undefined), HEARD.en);
	});
});

it("stops its process once idle", { skip: MODEL_SKIP }, async () => {
	const engine = new Engine(ENTRY, { idleMs: 200 });
	await engine.transcribe((await modelIn(MODEL_FOLDER))!, joined(silence(1)), undefined);
	const { pid } = engine;
	assert.notEqual(pid, undefined);
	while (engine.pid !== undefined) await new Promise((resolve) => setTimeout(resolve, 50));
	while (alive(pid!)) await new Promise((resolve) => setTimeout(resolve, 50));
});

it("starts nothing where memory is short", async () => {
	const engine = new Engine(ENTRY, { free: () => 500 * 1024 ** 2 });
	const files = { encoder: "e", decoder: "d", joiner: "j", tokens: "t", vad: "v" };
	assert.throws(() => engine.warm(files), { why: "memory" });
	await assert.rejects(engine.transcribe(files, new Uint8Array(2), undefined), { why: "memory" });
	assert.equal(engine.pid, undefined);
});

it("says why a broken model fails, without hanging", async () => {
	const engine = new Engine(ENTRY);
	const files = { encoder: "/no/e", decoder: "/no/d", joiner: "/no/j", tokens: "/no/t", vad: "/no/v" };
	await assert.rejects(engine.transcribe(files, new Uint8Array(2), undefined), { why: "failed" });
	engine.stop();
});

function memoryOf(pid: number): string {
	const status = readFileSync(`/proc/${pid}/status`, "utf8");
	const mb = (name: string) => Math.round(Number(new RegExp(`${name}:\\s+(\\d+)`).exec(status)![1]) / 1024);
	return `${mb("VmRSS")} MB held, ${mb("VmHWM")} MB at most`;
}

function alive(pid: number): boolean {
	try {
		return process.kill(pid, 0);
	} catch {
		return false;
	}
}
