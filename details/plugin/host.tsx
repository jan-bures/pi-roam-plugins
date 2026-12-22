// The details of the session on screen: the title bar's button, the command, and the form there is room for: a card
// beside the chat (its open state remembered), else a popover from the button, on a phone a sheet (each opened for the
// moment). Mounted with the side view's commands: once per session view, inside its area's openers.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	Popover,
	SheetFrame,
	useCommand,
	useCommandKeys,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import {
	OpenConversationProvider,
	type SessionSide,
	SessionSideProvider,
	TranscriptColumn,
	useOpenConversation,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactElement, type ReactNode, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { moveChat } from "./chat-shift.tsx";
import styles from "./details.module.css";
import { messages } from "./messages.ts";
import { CardOpen, DetailsIcon, ToggleDetails } from "./own.web.ts";
import { DetailsPanel } from "./panel.tsx";
import { useRoom } from "./room.ts";

const SHEET = "local.details";

export function DetailsHost(props: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [cardOpen, setCardOpen] = usePageSlot(CardOpen);
	const popup = usePopup();
	const sheet = useSheet();
	const anchor = useRef<HTMLDivElement>(null);
	const column = useRef<HTMLDivElement>(null);
	const card = useRef<HTMLDivElement>(null);
	const focus = useRef<HTMLDivElement>(null);
	const room = useRoom(anchor, column, card, !narrow);
	const form = narrow ? "sheet" : room === undefined ? "popover" : "card";
	const open = form === "sheet" ? sheet.isOpen(SHEET) : form === "popover" ? popup.open : cardOpen;
	const { onOpenChange } = popup;
	const area = useSessionSide()?.area;
	const pane = cardOpen ? room?.pane : undefined;
	const shift = room?.shift ?? 0;
	// Before the paint: the card never shows over the text it is about to clear.
	useLayoutEffect(
		() => (area === undefined || pane === undefined || shift === 0 ? undefined : moveChat(area, pane, shift)),
		[area, pane, shift],
	);
	const toggle = () => {
		if (form === "card") setCardOpen(!cardOpen);
		else if (form === "popover") onOpenChange(!open);
		else if (open) sheet.close();
		else sheet.open(SHEET);
	};
	useCommand(ToggleDetails, toggle);
	// A press that opened a view leaves the focus to it, never back on the button.
	const left = useRef(false);
	const leavePopover = useCallback(() => {
		left.current = true;
		onOpenChange(false);
	}, [onOpenChange]);
	const finalFocus = useCallback(() => {
		const stays = !left.current;
		left.current = false;
		return stays;
	}, []);
	const panel = <DetailsPanel {...props} />;
	return (
		<>
			<TitleBarItem id="local.details.toggle">
				{form === "popover" ? (
					<Popover.Root popup={popup}>
						<Tip label={open ? t("hide") : t("show")}>
							<Popover.Trigger render={<ToggleButton open={open} />} />
						</Tip>
						<Popover.Portal>
							<Popover.Positioner align="end" side="bottom" sideOffset={4}>
								{/* The popup itself takes the focus: no row looks chosen before one is. */}
								<Popover.Popup
									aria-label={t("details")}
									className={styles.popover}
									data-details="popover"
									finalFocus={finalFocus}
									initialFocus={focus}
									ref={focus}
								>
									<Leaving then={leavePopover}>{panel}</Leaving>
								</Popover.Popup>
							</Popover.Positioner>
						</Popover.Portal>
					</Popover.Root>
				) : (
					<Tip label={open ? t("hide") : t("show")}>
						<ToggleButton onClick={toggle} open={open} />
					</Tip>
				)}
			</TitleBarItem>
			<div className={styles.anchor} ref={anchor}>
				<div aria-hidden className={styles.probe}>
					<TranscriptColumn>
						<div ref={column} />
					</TranscriptColumn>
					<div className={styles.cardWidth} ref={card} />
				</div>
				{room !== undefined && cardOpen && !narrow ? (
					<aside
						aria-label={t("details")}
						className={styles.card}
						data-details="card"
						style={{ insetBlockStart: room.top, left: room.left, maxBlockSize: room.maxHeight }}
					>
						{panel}
					</aside>
				) : null}
			</div>
			{narrow && sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("details")}>
					<div data-details="sheet">
						<Leaving then={sheet.close}>{panel}</Leaving>
					</div>
				</SheetFrame>
			) : null}
		</>
	);
}

/** The title bar's button; what it opens names itself by its look (pressed while open). */
function ToggleButton({ open, ...props }: { readonly open: boolean; readonly onClick?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<IconButton
			{...props}
			aria-expanded={open}
			aria-label={t("details")}
			className={styles.toggle}
			data-details-toggle=""
			density="compact"
			hierarchy="tertiary"
		>
			<DetailsIcon />
		</IconButton>
	);
}

/** `children`, a button, with a tooltip saying what a press does and the command's keys. */
function Tip({ label, children }: { readonly label: string; readonly children: ReactElement }) {
	const keys = useCommandKeys(ToggleDetails);
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="bottom">
					<Tooltip.Popup>{keys === null ? label : `${label} (${keys})`}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/**
 * `children` whose presses that open a view of the session call `then` after it, so no popover or sheet covers what
 * opened: a view already open moves the page nowhere, which alone would leave them there.
 */
function Leaving({ then, children }: { readonly then: () => void; readonly children: ReactNode }) {
	const side = useSessionSide();
	const open = useOpenConversation();
	const leavingSide = useMemo(
		(): SessionSide | undefined =>
			side && {
				area: side.area,
				// One of `open`'s two forms, handed on as it came.
				open: ((...args: Parameters<SessionSide["open"]>) => {
					side.open(...args);
					then();
				}) as SessionSide["open"],
			},
		[side, then],
	);
	const leavingOpen = useMemo(
		() =>
			open &&
			((conversation: ConversationKey) => {
				open(conversation);
				then();
			}),
		[open, then],
	);
	return (
		<SessionSideProvider value={leavingSide}>
			<OpenConversationProvider value={leavingOpen}>{children}</OpenConversationProvider>
		</SessionSideProvider>
	);
}
