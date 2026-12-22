// Where the speech model is on this machine.

import { access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { MODEL_NAME, VAD_NAME } from "./release.ts";

/** The files the engine loads, by full path. */
export type ModelFiles = {
	readonly encoder: string;
	readonly decoder: string;
	readonly joiner: string;
	readonly tokens: string;
	/** Silero's voice detector: finds the pauses a long recording is cut at. */
	readonly vad: string;
};

/** Droid's voice cache: another app's, only ever read. */
export function droidFolder(home: string): string {
	return join(home, ".cache", "droid", "voice", MODEL_NAME);
}

/** The model in `folder`, its voice detector in it or beside it; undefined unless every file can be read. */
export async function modelIn(folder: string): Promise<ModelFiles | undefined> {
	const files = {
		encoder: join(folder, "encoder.int8.onnx"),
		decoder: join(folder, "decoder.int8.onnx"),
		joiner: join(folder, "joiner.int8.onnx"),
		tokens: join(folder, "tokens.txt"),
	};
	for (const file of Object.values(files)) if (!(await readable(file))) return undefined;
	for (const vad of [join(folder, VAD_NAME), join(dirname(folder), VAD_NAME)])
		if (await readable(vad)) return { ...files, vad };
	return undefined;
}

async function readable(file: string): Promise<boolean> {
	return access(file).then(
		() => true,
		() => false,
	);
}
