// The side pane (`SideChatPane`): one side chat, its transcript over a composer; or, with none named, the start page:
// the earlier side chats and a composer whose first message starts a new one. A chat exists only once it was asked
// something, so an unused pane leaves nothing behind. On a phone the coding app shows it as a view of its own.

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import { type Context, checkValue, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, COMPACT_COMMAND, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConfirmPopover,
	DeleteIcon,
	ErrorLine,
	ForumIcon,
	type Held,
	NotAvailable,
	type RouteShape,
	useCommand,
	useHeld,
	useMessages,
	VisibilityIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import {
	AttachDrop,
	Composer,
	type ComposerHandle,
	type Quote,
	type SideCommandsProps,
	type SidePartProps,
	type SideTabNameProps,
	Transcript,
	TranscriptColumn,
	TranscriptDock,
	useOpenConversation,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddToChat } from "./answer-foot.tsx";
import { ChatRows } from "./chat-rows.tsx";
import { chatComposer, composerShown, quoteInto, startComposer } from "./composers.ts";
import { type SideChat, SideChats } from "./contract.ts";
import { SideChatPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { NewSideChat } from "./new-command.ts";
import styles from "./side-chat.module.css";

/** The pane's piece of the address: a conversation's key, checked, or nothing. */
export const sideChatRoute: RouteShape<ConversationKey | undefined> = {
	parse: ([key, ...inner]) => {
		if (key === undefined) return { value: undefined, inner: [] };
		return checkValue(ConversationKey, key) === undefined ? { value: key as ConversationKey, inner } : undefined;
	},
	format: (conversation) => (conversation === undefined ? [] : [conversation]),
};

const READ = ["chats"] as const;
const NO_READ = [] as const;

export function SideChatPaneView({ session, conversation: main, route }: SidePartProps<ConversationKey | undefined>) {
	const { t } = useMessages(messages);
	const hold = useHeld(SideChats, { session }, READ);
	const shown = route.value;
	const { replace } = route;
	const tabs = useSessionTabs();
	const start = tabs?.views.find(({ pane }) => isTabOf(pane, undefined))?.pane;
	// The start page gives way to the chat it opened: a tab each would leave an empty one behind every question. Closed
	// from here, once the chat shows: closed in the same step, the move to the chat is lost.
	useEffect(() => {
		if (shown === undefined || !openedFromStart.delete(shown)) return;
		if (start !== undefined) tabs?.close([start]);
	}, [shown, start, tabs]);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
	}
	const { chats } = hold.held.data;
	const can = hold.held.can.send;
	const own = tabs?.views.find(({ pane }) => isTabOf(pane, shown))?.pane;
	if (shown === undefined) {
		const open = (conversation: ConversationKey) => {
			openedFromStart.add(conversation);
			replace(conversation);
		};
		const ask =
			can &&
			(async (parts: readonly SendPart[], ctx: Context) => {
				const made = await can.open({ from: main, parts: [...parts], requestId: uuidv7() }, ctx);
				open(made.conversation);
			});
		return <Start chats={chats} main={main} onOpen={open} session={session} start={ask} />;
	}
	const chat = chats.find(({ conversation }) => conversation === shown);
	const all = () => replace(undefined);
	if (chat === undefined)
		return (
			<div className={styles.gone}>
				<Text>{t("deleted")}</Text>
				<Button density="compact" hierarchy="secondary" onClick={all}>
					{t("allChats")}
				</Button>
			</div>
		);
	const remove =
		can &&
		(async (ctx: Context) => {
			await can.remove({ conversation: shown }, ctx);
			if (own === undefined) all();
			else tabs?.close([own]);
		});
	return <Chat chat={chat} key={shown} onAll={all} remove={remove} session={session} />;
}

/** The side chats the start page just opened, until their tab shows. */
const openedFromStart = new Set<ConversationKey>();

/**
 * Whether tab `pane` is this entry's at `shown`. The coding app tells a view its piece but not its tab, whose id ends
 * with the piece; should that change, the tab only stays open.
 */
function isTabOf(pane: string, shown: ConversationKey | undefined): boolean {
	return pane.endsWith(shown === undefined ? SideChatPane.part : `${SideChatPane.part}/${shown}`);
}

/** The start page: what a side chat is, the earlier ones, and with `start` (Send) the composer. */
function Start(props: {
	readonly session: SessionId;
	readonly main: ConversationKey;
	readonly chats: readonly SideChat[];
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly start: ((parts: readonly SendPart[], ctx: Context) => Promise<void>) | undefined;
}) {
	const { t } = useMessages(messages);
	const { session, main, chats, onOpen, start } = props;
	const area = useSessionSide()?.area;
	const composer = useRef<ComposerHandle>(null);
	const composerRef = useCallback(
		(handle: ComposerHandle | null) => {
			composer.current = handle;
			if (handle === null || area === undefined) return;
			const gone = composerShown(startComposer(area), handle);
			return () => {
				gone();
				composer.current = null;
			};
		},
		[area],
	);
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation: main }), [session, main]);
	const footer = useMemo(() => <ReadOnly />, []);
	return (
		<AttachDrop to={composer}>
			<div className={styles.pane} data-side-chat-start="">
				<div className={styles.start}>
					<TranscriptColumn>
						<div className={styles.intro}>
							<Text>{t("intro")}</Text>
							{chats.length === 0 ? null : (
								<section aria-label={t("listTitle")}>
									<h2 className={styles.heading}>{t("listTitle")}</h2>
									<ChatRows chats={chats} onOpen={onOpen} />
								</section>
							)}
						</div>
					</TranscriptColumn>
				</div>
				{start === undefined ? null : (
					<TranscriptDock>
						<Composer
							draft={`side-chat-start/${session}`}
							footer={footer}
							placeholder={t("placeholder")}
							ref={composerRef}
							send={(parts, _how, ctx) => start(parts, ctx)}
							where={where}
						/>
					</TranscriptDock>
				)}
			</div>
		</AttachDrop>
	);
}

/** A side chat: what it took over and everything since, and for a reader with Send its composer. */
function Chat(props: {
	readonly session: SessionId;
	readonly chat: SideChat;
	readonly onAll: () => void;
	readonly remove: ((ctx: Context) => Promise<void>) | undefined;
}) {
	const { t } = useMessages(messages);
	const { session, chat, onAll, remove } = props;
	const { conversation, from, at } = chat;
	const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const can = feed.kind === "ready" ? feed.held.can : undefined;
	const writes = can?.send !== undefined;
	const openConversation = useOpenConversation();
	const composer = useRef<ComposerHandle>(null);
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const add = useMemo(
		() => ({
			since: at,
			add: writes
				? (quoted: Quote) => {
						// Shown first: on a phone the chat's composer comes only then.
						openConversation?.(from);
						quoteInto(chatComposer(session, from), quoted);
					}
				: undefined,
		}),
		[writes, openConversation, session, from, at],
	);
	return (
		<AttachDrop to={composer}>
			<div className={styles.pane} data-side-chat={conversation}>
				<AddToChat value={add}>
					<Transcript conversation={conversation} onQuote={writes ? quote : undefined} session={session} />
				</AddToChat>
				<TranscriptDock>
					<div className={styles.bar}>
						<Button density="compact" hierarchy="tertiary" onClick={onAll}>
							<ForumIcon />
							{t("allChats")}
						</Button>
						{remove === undefined ? null : (
							<ConfirmPopover
								act={t("deleteAct")}
								onConfirm={remove}
								text={t("deleteText")}
								title={t("deleteTitle")}
								trigger={
									<IconButton aria-label={t("deleteChat")} hierarchy="tertiary">
										<DeleteIcon />
									</IconButton>
								}
							/>
						)}
					</div>
					{can?.send === undefined ? null : (
						<ChatComposer can={can} composer={composer} conversation={conversation} session={session} />
					)}
				</TranscriptDock>
			</div>
		</AttachDrop>
	);
}

/** The feed's own composer rather than the session's: a side chat keeps the main chat's model, so it has no picker. */
function ChatComposer(props: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly can: Held<typeof AgentConversation>["can"];
	readonly composer: RefObject<ComposerHandle | null>;
}) {
	const { t } = useMessages(messages);
	const { session, conversation, can, composer } = props;
	const [busy, setBusy] = useState(false);
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const footer = useMemo(() => <ReadOnly />, []);
	const send = async (parts: readonly SendPart[], whenBusy: "steer" | "followUp", ctx: Context) => {
		// `/compact` is in the composer's list wherever the reader may compact, so it works here as in the main chat.
		const [only] = parts;
		const compact = parts.length === 1 && typeof only === "string" ? COMPACT.exec(only) : null;
		if (compact !== null && can.configure !== undefined) {
			const instructions = compact[1]?.trim() ?? "";
			return can.configure.compact(instructions === "" ? {} : { instructions }, ctx);
		}
		return can.send?.submit({ parts: [...parts], whenBusy, to: "agent", requestId: uuidv7() }, ctx);
	};
	return (
		<>
			<Busy conversation={conversation} onBusy={setBusy} session={session} />
			<Composer
				draft={chatComposer(session, conversation)}
				footer={footer}
				placeholder={t("placeholder")}
				ref={composer}
				send={(parts, { whenBusy }, ctx) => send(parts, whenBusy, ctx)}
				stop={busy ? can.stop?.abort : undefined}
				where={where}
			/>
		</>
	);
}

const COMPACT = new RegExp(`^/${COMPACT_COMMAND}(?:\\s+([\\s\\S]*))?$`);

const VIEW = ["view"] as const;

/** Reports whether the side chat works. Apart, as the view changes with each streamed piece and the composer must not. */
function Busy(props: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly onBusy: (busy: boolean) => void;
}) {
	const { session, conversation, onBusy } = props;
	const hold = useHeld(AgentConversation, { session, conversation }, VIEW);
	// The feed's view is Durable's, `unknown` on its contract.
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null) : null;
	const live = view?.docs["pi.live"] as { readonly run?: unknown } | undefined;
	const busy = live?.run !== undefined;
	useEffect(() => onBusy(busy), [busy, onBusy]);
	return null;
}

type ConversationView = { readonly docs: Readonly<Record<string, unknown>> };

function ReadOnly() {
	const { t } = useMessages(messages);
	return (
		<span className={styles.readOnly} data-side-chat-read-only="">
			<VisibilityIcon />
			{t("readOnly")}
		</span>
	);
}

/** The tab's name: the side chat's. */
export function SideChatTabName({ session, value, onName }: SideTabNameProps<ConversationKey | undefined>) {
	const hold = useHeld(SideChats, { session }, READ);
	const chats = hold.kind === "ready" ? hold.held.data.chats : undefined;
	const title = chats?.find(({ conversation }) => conversation === value)?.title;
	const name = title === "" ? undefined : title;
	useEffect(() => onName(name), [name, onName]);
	return null;
}

export function SideChatCommands({ open }: SideCommandsProps<ConversationKey | undefined>) {
	useCommand(NewSideChat, () => open(undefined));
	return null;
}
