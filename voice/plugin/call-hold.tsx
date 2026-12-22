// What every open page does for a call: draws its bar over whatever is shown, hands what was asked to the chat's agent,
// and tells the voice what the agent wrote.

import { IconButton, Link } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	CloseIcon,
	type ConversationView,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import styles from "./call.module.css";
import { type CallState, calls, type Request } from "./call.ts";
import { CallEndIcon, MicIcon, MicOffIcon } from "./call-icons.tsx";
import { HangUp } from "./contract.ts";
import { messages } from "./messages.ts";
import { asMessage, cut, forSpeech, newestOf, newsAfter, worksIn } from "./words.ts";

const VIEW = ["view"] as const;
const INFO = ["info"] as const;
const WISH = ["wish"] as const;
/** What the voice gets of one answer: it says the gist, the chat has the rest. */
const ANSWER_MAX = 3000;
const PROGRESS_MAX = 450;

export function CallHold() {
	const { call, ending } = useSyncExternalStore(calls.subscribe, calls.read);
	// The page going, or this plugin's code being replaced: no microphone stays open behind it.
	useEffect(() => {
		const leave = () => calls.hangUp();
		window.addEventListener("pagehide", leave);
		return () => {
			window.removeEventListener("pagehide", leave);
			leave();
		};
	}, []);
	const { t } = useMessages(messages);
	if (call !== undefined) return <OnCall call={call} key={`${call.session}/${call.conversation}`} />;
	if (ending === undefined) return null;
	return (
		<div className={styles.bar} data-voice-ending={ending} role="alert">
			<span className={styles.words}>{t(ending)}</span>
			<IconButton aria-label={t("close")} onClick={() => calls.forget()} type="button">
				<CloseIcon />
			</IconButton>
		</div>
	);
}

function OnCall({ call }: { readonly call: CallState }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const works = useAgent(call);
	const place = useWorkspace(call.session, INFO);
	const name = place.kind === "ready" ? place.held.data.info.name : "";
	const { connected, line, muted, seconds } = call;
	const status = !connected ? t("calling") : works ? t("working") : muted ? t("muted") : t("listening");
	return (
		<section aria-label={t("inChat", name)} className={styles.bar} data-voice-bar={connected ? "on" : "calling"}>
			<div className={styles.words}>
				<div className={styles.head}>
					<span aria-hidden="true" className={styles.dot} data-state={!connected || muted ? "quiet" : "live"} />
					<output>{status}</output>
					{connected ? <span data-voice-time="">{clock(seconds)}</span> : null}
					<Link className={styles.name} href={links.href({ kind: "workspace", workspace: call.session })}>
						{name}
					</Link>
				</div>
				{line === undefined ? null : (
					<p className={styles.line} data-voice-line={line.role}>
						{line.role === "user" ? `${t("you")}: ` : ""}
						{tail(line.text)}
					</p>
				)}
			</div>
			<IconButton
				aria-label={muted ? t("unmute") : t("mute")}
				aria-pressed={muted}
				data-voice-mute=""
				density="default"
				hierarchy="tertiary"
				onClick={() => calls.mute(!muted)}
				type="button"
			>
				{muted ? <MicOffIcon /> : <MicIcon />}
			</IconButton>
			<IconButton
				aria-label={t("hangUp")}
				data-voice-hang-up=""
				density="default"
				hierarchy="primary"
				onClick={() => calls.hangUp()}
				semantic="negative"
				type="button"
			>
				<CallEndIcon />
			</IconButton>
		</section>
	);
}

/** Carries words both ways between the call and its chat; whether the agent works. */
function useAgent({ session, conversation, connected, requests }: CallState): boolean {
	const hold = useHeld(AgentConversation, { session, conversation }, VIEW);
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null) : null;
	const send = hold.kind === "ready" ? hold.held.can.send : undefined;
	const { overlap } = useAction();
	const [works, setWorks] = useState(false);
	/** The newest entry the voice knows of. */
	const known = useRef<number | undefined>(undefined);
	/** The request the agent's next answer is about. */
	const asked = useRef<string | undefined>(undefined);
	const sent = useRef(new Set<string>());

	const read = useEffectEvent((now: ConversationView) => {
		const working = worksIn(now);
		setWorks(working);
		if (working) calls.stirred();
		// Not before the voice can hear it; what came while it was called is told then.
		if (known.current === undefined) known.current = newestOf(now);
		if (!connected) return;
		const news = newsAfter(now, known.current);
		known.current = Math.max(known.current, newestOf(now));
		for (const { kind, text } of news) {
			const about = asked.current;
			if (kind === "progress") calls.tell(cut(forSpeech(text), PROGRESS_MAX), { speak: false, about });
			else {
				const said =
					kind === "answer"
						? cut(forSpeech(text), ANSWER_MAX)
						: kind === "failed"
							? "The work stopped with an error. The chat shows it."
							: "The work was stopped.";
				calls.tell(said, { speak: true, about });
				asked.current = undefined;
			}
		}
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: what came before the connection is told once it is there.
	useEffect(() => {
		if (view !== null) read(view);
	}, [view, connected]);

	// The agent ends the call: at once, or when it is done, so that its last answer is told.
	const hangUp = useHeld(HangUp, { session }, WISH);
	const wish = hangUp.kind === "ready" ? hangUp.held.data.wish : undefined;
	const before = useRef<number | undefined>(undefined);
	useEffect(() => {
		if (wish === undefined) return;
		before.current ??= wish.asked;
		if (wish.asked === before.current || (wish.afterAnswer && works)) return;
		before.current = wish.asked;
		calls.leave(wish.afterAnswer);
	}, [wish, works]);

	const hand = useEffectEvent(async (request: Request) => {
		if (send === undefined || sent.current.has(request.id)) return;
		sent.current.add(request.id);
		asked.current = request.id;
		const parts = [asMessage(request.text, request.since, request.first)];
		// To a working agent it goes at its next step, as a message sent from the composer does.
		const result = await overlap((ctx) =>
			send.submit({ parts, whenBusy: "steer", to: "agent", requestId: uuidv7() }, ctx),
		);
		calls.handed(request.id);
		if (result.kind === "failed")
			calls.tell("The request could not be passed on. Ask the person to try again.", {
				speak: true,
				about: request.id,
			});
	});
	const able = send !== undefined;
	useEffect(() => {
		if (able) for (const request of requests) void hand(request);
	}, [requests, able]);
	return works;
}

/** The end of what is being said: the bar has room for two lines. */
function tail(text: string): string {
	return text.length <= 140 ? text : `…${text.slice(-139)}`;
}

function clock(seconds: number): string {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
