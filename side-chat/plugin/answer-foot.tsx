// The buttons under an answer: "Add to chat" in a side chat, "Ask in side chat" in any other transcript beside an area.
// The transcript has no menu for selected text, so "Ask in side chat" takes the words selected in its answer, if any.

import { Button, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { ForumIcon, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type AnswerFootProps, type Quote, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { createContext, type MouseEvent, type ReactElement, useContext } from "react";
import { quoteInto, startComposer } from "./composers.ts";
import { SideChatPane } from "./contract.web.ts";
import { messages } from "./messages.ts";

/**
 * Set around a side chat's transcript: puts an answer into the chat it was asked beside (`undefined`: may not). Only
 * for answers given `since` it started; the ones above are that chat's own.
 */
export const AddToChat = createContext<
	{ readonly add: ((quote: Quote) => void) | undefined; readonly since: number } | undefined
>(undefined);

export function SideAnswerFoot(props: AnswerFootProps) {
	const { t } = useMessages(messages);
	const { BuiltIn, answer, quote, quoteButton, time } = props;
	const inSide = useContext(AddToChat);
	const side = useSessionSide();
	const whole: Quote = { kind: "answer", ...answer };
	let action: ReactElement | null = null;
	if (inSide !== undefined) {
		const { add, since } = inSide;
		const own = time !== null && Date.parse(time.dateTime) >= since;
		if (add !== undefined && own)
			action = (
				<Button density="compact" hierarchy="tertiary" onClick={() => add(whole)}>
					{t("addToChat")}
				</Button>
			);
	} else if (side !== undefined && quote !== null) {
		const ask = (event: MouseEvent<HTMLElement>) => {
			const selected = selectedIn(event.currentTarget.closest("article"));
			side.open(SideChatPane, undefined);
			quoteInto(startComposer(side.area), selected === "" ? whole : { kind: "text", markdown: selected });
		};
		action = <Action icon={<ForumIcon />} label={t("askInSide")} onClick={ask} />;
	}
	return (
		<BuiltIn
			{...props}
			quoteButton={
				action === null ? (
					quoteButton
				) : (
					<>
						{quoteButton}
						{action}
					</>
				)
			}
		/>
	);
}

/** The words selected inside `answer`; none for a selection that reaches out of it. */
function selectedIn(answer: Element | null): string {
	const selection = document.getSelection();
	if (answer === null || selection === null || selection.isCollapsed) return "";
	if (!answer.contains(selection.anchorNode) || !answer.contains(selection.focusNode)) return "";
	return selection.toString().trim();
}

/** As the foot's own buttons: a press keeps the focus and the selection where they are. */
function Action(props: {
	readonly icon: ReactElement;
	readonly label: string;
	readonly onClick: (event: MouseEvent<HTMLElement>) => void;
}) {
	const narrow = useNarrowViewport();
	return (
		<Tooltip.Root disabled={narrow}>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={props.label}
						onClick={props.onClick}
						onMouseDown={(event) => event.preventDefault()}
						onPointerDown={(event) => event.preventDefault()}
					>
						{props.icon}
					</IconButton>
				}
			/>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{props.label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
