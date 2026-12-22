// A pane's connection to the session's browser as React state, and the canvas its pictures are drawn on.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { addToMessage } from "./composer-bridge.ts";
import { BrowserView } from "./own.ts";
import { ViewLink } from "./view-link.ts";
import type { BrowserState, PaneMessage, ServerMessage } from "./wire.ts";

type Told<T extends ServerMessage["type"]> = Extract<ServerMessage, { readonly type: T }>;

export type View = {
	readonly state: BrowserState | undefined;
	/** Whether the person may act, not only watch. */
	readonly acts: boolean;
	readonly refused: boolean;
	/** Whether a picture of the page was drawn. */
	readonly drawn: boolean;
	readonly options: Told<"options">["options"] | undefined;
	readonly probed: Told<"probed">["box"] | undefined;
	/** The last refusal's words, and how many picks went into the message. */
	readonly why: string | undefined;
	readonly added: number;
	readonly send: (message: PaneMessage) => void;
	readonly forget: (what: "options" | "probed" | "why") => void;
};

const NOTHING = [] as const;

export function useView(
	session: SessionId,
	canvas: RefObject<HTMLCanvasElement | null>,
	box: RefObject<HTMLElement | null>,
	onPicture: () => void,
): View {
	const hold = useHeld(BrowserView, { session }, NOTHING);
	const view = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(view);
	const run = useRef(action.overlap);
	run.current = action.overlap;
	const link = useRef<ViewLink>(undefined);
	const [told, setTold] = useState<Omit<View, "send" | "forget">>(EMPTY);
	const picture = useRef(onPicture);
	picture.current = onPicture;

	useEffect(() => {
		if (view === undefined) return;
		let onScreen = false;
		const seen = () =>
			link.current?.send({ type: "visible", on: onScreen && document.visibilityState === "visible" });
		const opened = new ViewLink(
			(context) => view.attach({}, context),
			() => run.current,
			{
				onOpened: seen,
				onRefused: () => setTold((now) => ({ ...now, refused: true })),
				onPicture: async (jpeg) => {
					try {
						const image = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
						draw(canvas.current, image);
						picture.current();
						setTold((now) => (now.drawn ? now : { ...now, drawn: true }));
					} catch {
						// A picture that can't be drawn is skipped for the next.
					} finally {
						opened.send({ type: "drawn" });
					}
				},
				onMessage: (message) => {
					if (message.type === "picked") addToMessage(session, message.pick);
					setTold((now) => after(now, message));
				},
			},
		);
		link.current = opened;
		// Pictures come only while the pane is on screen.
		const observer = new IntersectionObserver(([entry]) => {
			onScreen = entry?.isIntersecting === true;
			seen();
		});
		if (box.current !== null) observer.observe(box.current);
		document.addEventListener("visibilitychange", seen);
		return () => {
			observer.disconnect();
			document.removeEventListener("visibilitychange", seen);
			opened.stop();
			link.current = undefined;
			setTold(EMPTY);
		};
	}, [view, session, canvas, box]);

	const send = useCallback((message: PaneMessage) => link.current?.send(message), []);
	const forget = useCallback(
		(what: "options" | "probed" | "why") => setTold((now) => ({ ...now, [what]: undefined })),
		[],
	);
	const gone = hold.kind === "unavailable" || hold.kind === "failed";
	return { ...told, refused: told.refused || gone, send, forget };
}

const EMPTY: Omit<View, "send" | "forget"> = {
	state: undefined,
	acts: false,
	refused: false,
	drawn: false,
	options: undefined,
	probed: undefined,
	why: undefined,
	added: 0,
};

function after(now: Omit<View, "send" | "forget">, message: ServerMessage): Omit<View, "send" | "forget"> {
	switch (message.type) {
		case "state": {
			const { state, acts } = message;
			const at = ({ tabs, active }: BrowserState) => tabs.find(({ id }) => id === active)?.url;
			const moved = state.active !== now.state?.active || (now.state !== undefined && at(state) !== at(now.state));
			return {
				...now,
				state,
				acts,
				drawn: now.drawn && state.active !== null,
				...(moved ? { options: undefined, probed: undefined, why: undefined } : {}),
			};
		}
		case "options":
			return { ...now, options: message.options };
		case "probed":
			return { ...now, probed: message.box };
		case "picked":
			return { ...now, probed: undefined, why: undefined, added: now.added + 1 };
		case "refused":
			return { ...now, why: message.why };
		case "ping":
			return now;
	}
}

function draw(canvas: HTMLCanvasElement | null, image: ImageBitmap): void {
	if (canvas !== null) {
		if (canvas.width !== image.width || canvas.height !== image.height) {
			canvas.width = image.width;
			canvas.height = image.height;
		}
		canvas.getContext("2d")?.drawImage(image, 0, 0);
	}
	image.close();
}
