// One composer's dictation: from the press to the text at the caret.

import { withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Dictation } from "./contract.ts";
import { MicrophoneFailure, type Recorder, record } from "./recorder.ts";
import { transcribe } from "./send.ts";

/** What the person is told after a dictation: a message of the plugin, or a refused call's words. */
export type Told =
	| "added"
	| "limit"
	| "silence"
	| "offline"
	| MicrophoneFailure["why"]
	| Exclude<Awaited<ReturnType<typeof transcribe>>, { text: string }>["refused"];

export type DictationState = "idle" | "starting" | "recording" | "transcribing";

const NOTHING = [] as const;

type Run = { readonly gone: AbortController; recorder?: Recorder | undefined };

export function useDictation({ where, insert, focus }: ComposerButtonProps, level: (level: number) => void) {
	const hold = useHeld(Dictation, {}, NOTHING);
	const server = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(server);
	const [state, setState] = useState<DictationState>("idle");
	const [seconds, setSeconds] = useState(0);
	const [told, setTold] = useState<Told>();
	/** The dictation under way: aborted, nothing of it reaches the draft. */
	const run = useRef<Run | undefined>(undefined);

	const discard = () => {
		const now = run.current;
		run.current = undefined;
		now?.gone.abort();
		now?.recorder?.discard();
		setState("idle");
	};
	const failed = (why: Told) => {
		discard();
		setTold(why);
	};

	const start = async () => {
		if (run.current !== undefined || server === undefined) return;
		const own: Run = { gone: new AbortController() };
		run.current = own;
		setTold(undefined);
		setSeconds(0);
		setState("starting");
		// The model loads while the person speaks, and they hear at once when there is none.
		void action
			.overlap((ctx) => server.prepare({}, withAbortSignal(own.gone.signal, ctx)))
			.then((ready) => {
				if (run.current !== own || ready.kind !== "done" || ready.value.refused === "") return;
				failed(ready.value.refused);
			});
		try {
			const recorder = await record(
				{ level, seconds: setSeconds, over: (why) => void finish(why === "limit" ? "limit" : "added") },
				own.gone.signal,
			);
			if (run.current !== own) return recorder.discard();
			own.recorder = recorder;
			setState("recording");
		} catch (error) {
			if (run.current === own) failed(error instanceof MicrophoneFailure ? error.why : "inUse");
		}
	};

	const finish = async (then: "added" | "limit") => {
		const own = run.current;
		const recorder = own?.recorder;
		if (own === undefined || recorder === undefined || server === undefined) return;
		// Taken once: a second press while it is sent does nothing.
		own.recorder = undefined;
		setState("transcribing");
		const { signal } = own.gone;
		const recording = await recorder.take();
		if (recording.size === 0) return run.current === own ? failed("silence") : undefined;
		const address = await action.overlap((ctx) => server.address({}, withAbortSignal(signal, ctx)));
		if (run.current !== own) return;
		if (address.kind !== "done") return failed("offline");
		const answer = await transcribe(address.value.url, recording, signal).catch(() => undefined);
		if (run.current !== own || answer === undefined) return;
		if ("refused" in answer) return failed(answer.refused);
		if (answer.text === "") return failed("silence");
		run.current = undefined;
		setState("idle");
		setTold(then);
		insert(answer.text);
		// On a touch screen the focus would bring up the keyboard over what was just written.
		if (!window.matchMedia("(pointer: coarse)").matches) focus();
	};

	// Another conversation's draft in the same composer, or the composer gone: what was said was not meant for it.
	const place = `${where.workspace}/${where.conversation ?? ""}`;
	const leave = useEffectEvent(discard);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `place` is what ends the dictation.
	useEffect(() => () => leave(), [place]);

	return {
		state,
		seconds,
		told,
		ready: server !== undefined,
		start: () => void start(),
		finish: () => void finish("added"),
		discard,
		forget: () => setTold(undefined),
	};
}
