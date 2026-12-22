// The microphone on the page: 16 kHz, one channel, 16-bit samples, kept in memory until the recording is taken.

import { MAX_SECONDS, SAMPLE_RATE } from "./limits.ts";
import { CAPTURE_PATH } from "./plugin.ts";

/** Why recording could not start: a message of the plugin. */
export type MicrophoneProblem = "insecure" | "unsupported" | "denied" | "noMicrophone" | "inUse" | "reload";

export class MicrophoneFailure extends Error {
	readonly why: MicrophoneProblem;
	constructor(why: MicrophoneProblem, cause?: unknown) {
		super(`dictation: ${why}`, { cause });
		this.why = why;
	}
}

export type RecorderEvents = {
	/** How loud the last 50 ms were, 0 to 1. */
	readonly level: (level: number) => void;
	readonly seconds: (seconds: number) => void;
	/** The recording can't go on: it reached its longest, or the microphone went away. */
	readonly over: (why: "limit" | "gone") => void;
};

export type Recorder = {
	/** Ends the recording and answers its sound. */
	readonly take: () => Promise<Blob>;
	readonly discard: () => void;
};

/** Asks for the microphone and records from it; `signal` gives up, also while the browser still asks the person. */
export async function record(events: RecorderEvents, signal: AbortSignal): Promise<Recorder> {
	if (!window.isSecureContext) throw new MicrophoneFailure("insecure");
	if (navigator.mediaDevices === undefined || typeof AudioWorkletNode === "undefined")
		throw new MicrophoneFailure("unsupported");
	const stream = await navigator.mediaDevices
		.getUserMedia({
			audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
		})
		.catch((error: unknown) => {
			throw new MicrophoneFailure(problemOf(error), error);
		});
	const context = new AudioContext({ sampleRate: SAMPLE_RATE });
	const release = () => {
		for (const track of stream.getTracks()) track.stop();
		if (context.state !== "closed") void context.close();
	};
	try {
		signal.throwIfAborted();
		// A page opened before the plugin came doesn't allow its script yet (the page's CSP is fixed as it loads).
		await context.audioWorklet.addModule(CAPTURE_PATH).catch((error: unknown) => {
			throw new MicrophoneFailure("reload", error);
		});
		signal.throwIfAborted();
		return started(context, stream, release, events);
	} catch (error) {
		release();
		if (signal.aborted) throw signal.reason;
		if (error instanceof MicrophoneFailure) throw error;
		// Firefox can't bring a microphone to another sample rate.
		throw new MicrophoneFailure("unsupported", error);
	}
}

function started(context: AudioContext, stream: MediaStream, release: () => void, events: RecorderEvents): Recorder {
	const blocks: Int16Array<ArrayBuffer>[] = [];
	let samples = 0;
	let over = false;
	const flushed = Promise.withResolvers<void>();
	const node = new AudioWorkletNode(context, "dictation-capture");
	const end = (why: "limit" | "gone") => {
		if (over) return;
		over = true;
		events.over(why);
	};
	node.port.onmessage = ({ data }: MessageEvent<Float32Array | "flushed">) => {
		if (data === "flushed") return flushed.resolve();
		if (samples >= MAX_SECONDS * SAMPLE_RATE) return end("limit");
		blocks.push(sixteenBit(data));
		const before = Math.floor(samples / SAMPLE_RATE);
		samples += data.length;
		const seconds = Math.floor(samples / SAMPLE_RATE);
		if (seconds !== before) events.seconds(seconds);
		events.level(loudness(data));
	};
	context.createMediaStreamSource(stream).connect(node);
	// It plays silence; a node leading nowhere may never be run.
	node.connect(context.destination);
	for (const track of stream.getAudioTracks()) track.addEventListener("ended", () => end("gone"), { once: true });
	return {
		take: async () => {
			over = true;
			node.port.postMessage("flush");
			// A stopped audio thread (the device went away) never answers.
			await Promise.race([flushed.promise, new Promise((resolve) => setTimeout(resolve, 300))]);
			release();
			return new Blob(blocks);
		},
		discard: () => {
			over = true;
			release();
		},
	};
}

function sixteenBit(block: Float32Array): Int16Array<ArrayBuffer> {
	const samples = new Int16Array(block.length);
	for (let at = 0; at < block.length; at++) samples[at] = Math.max(-1, Math.min(1, block[at]!)) * 32_767;
	return samples;
}

/** Loudness as people hear it, roughly: -60 dB and less is 0, full scale 1. */
function loudness(block: Float32Array): number {
	let energy = 0;
	for (const sample of block) energy += sample * sample;
	return Math.max(0, 1 + (10 * Math.log10(energy / block.length + 1e-9)) / 60);
}

function problemOf(error: unknown): MicrophoneProblem {
	const name = error instanceof DOMException ? error.name : "";
	if (name === "NotAllowedError" || name === "SecurityError") return "denied";
	return name === "NotFoundError" ? "noMicrophone" : "inUse";
}
