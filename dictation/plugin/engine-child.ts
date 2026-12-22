// The speech engine's own process (`engine.ts` starts and stops it): sherpa-onnx is native code holding about 900 MB,
// so a crash or a shortage of memory here must not be the Pi server's. It gets recordings over the process channel,
// keeps none, writes nothing, and says nothing of what it heard but to its parent.

import { createRequire } from "node:module";
import { SAMPLE_RATE } from "./limits.ts";
import type { ModelFiles } from "./model-files.ts";
import { piecesOf, type Span } from "./pieces.ts";

export type ToEngine =
	| { readonly kind: "load"; readonly files: ModelFiles; readonly threads: number }
	| { readonly kind: "transcribe"; readonly job: number; readonly pcm: Uint8Array }
	| { readonly kind: "cancel"; readonly job: number };

export type FromEngine =
	| { readonly kind: "loaded" }
	| { readonly kind: "text"; readonly job: number; readonly text: string }
	| { readonly kind: "failed"; readonly job: number; readonly error: string };

/** What the detector looks at in one step (Silero's own window at 16 kHz). */
const WINDOW = 512;

// The package ships no types.
const sherpa = createRequire(import.meta.url)("sherpa-onnx-node");

let recognizer: {
	createStream(): { acceptWaveform(wave: { samples: Float32Array; sampleRate: number }): void };
	decodeAsync(stream: unknown): Promise<{ text: string }>;
};
let vad: {
	acceptWaveform(samples: Float32Array): void;
	isEmpty(): boolean;
	front(external: boolean): { start: number; samples: Float32Array };
	pop(): void;
	flush(): void;
	reset(): void;
};
const cancelled = new Set<number>();

async function load(files: ModelFiles, threads: number): Promise<void> {
	recognizer = await sherpa.OfflineRecognizer.createAsync({
		featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
		modelConfig: {
			transducer: { encoder: files.encoder, decoder: files.decoder, joiner: files.joiner },
			tokens: files.tokens,
			modelType: "nemo_transducer",
			numThreads: threads,
			provider: "cpu",
			debug: 0,
		},
	});
	vad = new sherpa.Vad(
		{
			sileroVad: {
				model: files.vad,
				threshold: 0.4,
				minSilenceDuration: 0.4,
				minSpeechDuration: 0.1,
				maxSpeechDuration: 20,
				windowSize: WINDOW,
			},
			sampleRate: SAMPLE_RATE,
			numThreads: 1,
			provider: "cpu",
			debug: 0,
		},
		60,
	);
}

async function transcribe(job: number, pcm: Uint8Array): Promise<string> {
	const samples = samplesOf(pcm);
	const texts: string[] = [];
	for (const { start, end } of piecesOf(speechIn(samples), samples)) {
		if (cancelled.has(job)) return "";
		const stream = recognizer.createStream();
		stream.acceptWaveform({ samples: samples.slice(start, end), sampleRate: SAMPLE_RATE });
		const text = (await recognizer.decodeAsync(stream)).text.trim();
		if (text !== "") texts.push(text);
	}
	return texts.join(" ");
}

/** 16-bit samples as floats, a quiet recording made louder: the model mishears very quiet sound. */
function samplesOf(pcm: Uint8Array): Float32Array {
	const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
	const samples = new Float32Array(pcm.byteLength / 2);
	let peak = 0;
	for (let at = 0; at < samples.length; at++) {
		const sample = view.getInt16(at * 2, true) / 32_768;
		samples[at] = sample;
		peak = Math.max(peak, Math.abs(sample));
	}
	if (peak > 0 && peak < 0.5) {
		// At most tenfold: more would make speech of a silent room's noise.
		const gain = Math.min(0.7 / peak, 10);
		for (let at = 0; at < samples.length; at++) samples[at]! *= gain;
	}
	return samples;
}

function speechIn(samples: Float32Array): Span[] {
	const spans: Span[] = [];
	const take = () => {
		for (; !vad.isEmpty(); vad.pop()) {
			const { start, samples: heard } = vad.front(false);
			spans.push({ start, end: Math.min(start + heard.length, samples.length) });
		}
	};
	vad.reset();
	for (let at = 0; at + WINDOW <= samples.length; at += WINDOW) {
		vad.acceptWaveform(samples.subarray(at, at + WINDOW));
		take();
	}
	vad.flush();
	take();
	return spans;
}

function send(message: FromEngine): void {
	process.send?.(message);
}

process.on("message", async (message: ToEngine) => {
	if (message.kind === "load") {
		// A failed load ends the process: its error is on stderr, which the parent keeps.
		await load(message.files, message.threads);
		send({ kind: "loaded" });
	} else if (message.kind === "cancel") cancelled.add(message.job);
	else {
		const { job, pcm } = message;
		try {
			send({ kind: "text", job, text: await transcribe(job, pcm) });
		} catch (error) {
			send({ kind: "failed", job, error: String(error) });
		} finally {
			cancelled.delete(job);
		}
	}
});

// SIGKILL: a normal exit runs native destructors under an inference still working, which crashes.
process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));

// No `oom_score_adj` here: run as a systemd service with its default `OOMPolicy=stop`, Pi is stopped whole when the
// kernel kills any process of it for memory, so offering this one first would take Pi down sooner, not save it.
