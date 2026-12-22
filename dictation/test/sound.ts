// Real speech for the tests: the wavs that come with the models on this machine, as the page would send them.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SAMPLE_RATE } from "../plugin/limits.ts";
import { droidFolder } from "../plugin/model-files.ts";

/** The model on this machine; the engine's tests are skipped without it. */
export const MODEL_FOLDER = droidFolder(homedir());
export const MODEL_SKIP: string | false = existsSync(MODEL_FOLDER) ? false : `no speech model at ${MODEL_FOLDER}`;

export const wavOf = (language: string) => join(MODEL_FOLDER, "test_wavs", `${language}.wav`);

/** A 16-bit mono wav as 16 kHz samples (a straight line between two is good enough here). */
export function samplesOf(path: string): Int16Array {
	const file = readFileSync(path);
	const rate = file.readUInt32LE(24);
	const at = file.indexOf("data") + 8;
	const count = Math.min(file.readUInt32LE(at - 4), file.length - at) >> 1;
	const out = new Int16Array(Math.floor((count * SAMPLE_RATE) / rate));
	for (let each = 0; each < out.length; each++) {
		const place = (each * rate) / SAMPLE_RATE;
		const left = Math.floor(place);
		const from = file.readInt16LE(at + left * 2);
		const to = left + 1 < count ? file.readInt16LE(at + (left + 1) * 2) : from;
		out[each] = Math.round(from + (to - from) * (place - left));
	}
	return out;
}

export const silence = (seconds: number) => new Int16Array(seconds * SAMPLE_RATE);

export function joined(...parts: readonly Int16Array[]): Uint8Array {
	const all = new Int16Array(parts.reduce((sum, { length }) => sum + length, 0));
	let at = 0;
	for (const part of parts) {
		all.set(part, at);
		at += part.length;
	}
	return new Uint8Array(all.buffer);
}

/** `samples` as a wav file. */
export function wavFile(pcm: Uint8Array): Buffer {
	const head = Buffer.alloc(44);
	head.write("RIFF", 0);
	head.writeUInt32LE(36 + pcm.length, 4);
	head.write("WAVEfmt ", 8);
	head.writeUInt32LE(16, 16);
	head.writeUInt16LE(1, 20);
	head.writeUInt16LE(1, 22);
	head.writeUInt32LE(SAMPLE_RATE, 24);
	head.writeUInt32LE(SAMPLE_RATE * 2, 28);
	head.writeUInt16LE(2, 32);
	head.writeUInt16LE(16, 34);
	head.write("data", 36);
	head.writeUInt32LE(pcm.length, 40);
	return Buffer.concat([head, pcm]);
}
