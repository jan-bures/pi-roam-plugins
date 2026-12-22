// The microphone beside Send, and the recording's row in its place while one is under way. Stop stands where the
// microphone was, so a second press in the same spot ends what the first began.

import { Composer, IconButton, Stack, Text, Tooltip } from "@earendil-works/elanor-react";
import {
	ArrowUpwardIcon,
	CloseIcon,
	Popover,
	type Popup,
	StopCircleIcon,
	useCommand,
	useCommandKeys,
	useKeyMatch,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, type ReactNode, useCallback, useEffect, useEffectEvent, useMemo, useRef } from "react";
import { ComposerSend, Dictate, Discard } from "./commands.ts";
import styles from "./dictate.module.css";
import { messages } from "./messages.ts";
import { MicIcon } from "./mic-icon.tsx";
import { useDictation } from "./use-dictation.ts";

const BARS = Array.from({ length: 12 }, (_, at) => at);
/** A bar's height in silence, so the row never looks empty. */
const REST = 0.12;

export function DictateButton(props: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const meter = useRef<HTMLSpanElement>(null);
	const here = useRef<HTMLSpanElement>(null);
	// Twenty times a second, so past React.
	const level = useCallback((now: number) => {
		const bars = [...(meter.current?.children ?? [])] as HTMLElement[];
		for (const [at, bar] of bars.entries())
			bar.style.transform = bars[at + 1]?.style.transform ?? `scaleY(${Math.max(REST, now)})`;
	}, []);
	const composer = Composer.useActions();
	const dictation = useDictation(props, level, () => composer.submit());
	const { state, told } = dictation;
	const keys = useCommandKeys(Dictate);
	const busy = state !== "idle";
	useCommand(
		Dictate,
		state === "recording" ? dictation.finish : busy || !dictation.ready ? undefined : dictation.start,
	);
	useCommand(Discard, busy ? dictation.discard : undefined);
	useComposerKeys(here, busy, dictation);

	const status =
		state === "recording" ? t("recording") : state === "transcribing" ? t("transcribing") : told ? t(told) : "";
	return (
		<span className={styles.row} data-dictation={state} ref={here}>
			<output className={styles.status}>{status}</output>
			{busy ? (
				<>
					<Tipped
						button={{ "aria-label": t("discard"), onClick: dictation.discard }}
						data="discard"
						tip={t("discardTitle")}
					>
						<CloseIcon />
					</Tipped>
					{state === "recording" ? (
						<>
							<span aria-hidden="true" className={styles.meter} ref={meter}>
								{BARS.map((at) => (
									<span key={at} />
								))}
							</span>
							<span aria-hidden="true" className={styles.words} data-dictation-time="">
								{clock(dictation.seconds)}
							</span>
						</>
					) : (
						<span aria-hidden="true" className={styles.words}>
							{t(state)}
						</span>
					)}
					<Tipped
						button={{
							"aria-label": t("stop"),
							disabled: state !== "recording",
							focusableWhenDisabled: true,
							hierarchy: "primary",
							onClick: dictation.finish,
							semantic: "negative",
						}}
						data="stop"
						tip={t("stop")}
					>
						<StopCircleIcon />
					</Tipped>
					<Tipped
						button={{
							"aria-label": t("send"),
							disabled: state === "starting" || dictation.sending,
							focusableWhenDisabled: true,
							onClick: dictation.send,
							semantic: "information",
						}}
						data="send"
						tip={t("send")}
					>
						<ArrowUpwardIcon />
					</Tipped>
				</>
			) : (
				<Problem
					forget={dictation.forget}
					text={told === undefined || told === "added" || told === "sent" ? undefined : t(told)}
				>
					<Tipped
						button={{ "aria-label": t("dictate"), disabled: !dictation.ready, onClick: dictation.start }}
						data="start"
						tip={keys === null ? t("dictate") : t("dictateKeys", keys)}
					>
						<MicIcon />
					</Tipped>
				</Problem>
			)}
		</span>
	);
}

function Tipped(props: {
	readonly button: ComponentProps<typeof IconButton>;
	readonly tip: string;
	readonly data: string;
	readonly children: ReactNode;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						data-dictation-press={props.data}
						density="default"
						hierarchy="tertiary"
						type="button"
						{...props.button}
					/>
				}
			>
				{props.children}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup>{props.tip}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** What went wrong, above the microphone until the person closes it or dictates again. */
function Problem(props: {
	readonly text: string | undefined;
	readonly forget: () => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { text, forget, children } = props;
	const anchor = useRef<HTMLSpanElement>(null);
	const popup = usePopup();
	const { open, onOpenChange } = popup;
	const show = useEffectEvent((next: boolean) => {
		if (next !== open) onOpenChange(next);
	});
	useEffect(() => show(text !== undefined), [text]);
	const closing = useMemo<Popup>(
		() => ({
			...popup,
			onOpenChange: (next) => {
				onOpenChange(next);
				if (!next) forget();
			},
		}),
		[popup, onOpenChange, forget],
	);
	return (
		<Popover.Root popup={closing}>
			<span ref={anchor}>{children}</span>
			<Popover.Portal>
				<Popover.Positioner anchor={anchor} side="top">
					<Popover.Popup
						aria-label={t("title")}
						className={styles.told}
						data-dictation-problem=""
						finalFocus={false}
						initialFocus={false}
					>
						<Stack align="start" direction="row" gap="small">
							<Text>{text}</Text>
							<IconButton aria-label={t("close")} onClick={() => closing.onOpenChange(false)} type="button">
								<CloseIcon />
							</IconButton>
						</Stack>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/**
 * Escape and the person's Send key pressed in the message's text while dictating: taken before the composer sees them,
 * whose own Escape stops the agent and whose Send would leave out the words still spoken. An open list of suggestions
 * and an input method keep theirs; on a touch screen Enter adds a line, as always there.
 */
function useComposerKeys(
	here: { readonly current: HTMLElement | null },
	busy: boolean,
	{ discard, send }: { readonly discard: () => void; readonly send: () => void },
): void {
	const isDiscard = useKeyMatch(Discard);
	const isSend = useKeyMatch(ComposerSend);
	const pressed = useEffectEvent((event: KeyboardEvent) => {
		const listing = event.target instanceof Element && event.target.closest("[data-popup-open]") !== null;
		if (event.isComposing || listing) return;
		const inText = event.target instanceof Element && event.target.closest("[data-message]") !== null;
		const sends = inText && isSend(event) && !window.matchMedia("(pointer: coarse)").matches;
		if (!sends && !isDiscard(event)) return;
		event.preventDefault();
		if (!sends) return discard();
		// Held back whole: the text's own handler would send what is typed.
		event.stopPropagation();
		send();
	});
	useEffect(() => {
		const composer = here.current?.closest<HTMLElement>("[data-composer]");
		if (!busy || !composer) return;
		const listener = (event: KeyboardEvent) => pressed(event);
		composer.addEventListener("keydown", listener, { capture: true });
		return () => composer.removeEventListener("keydown", listener, { capture: true });
	}, [busy, here]);
}

function clock(seconds: number): string {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
