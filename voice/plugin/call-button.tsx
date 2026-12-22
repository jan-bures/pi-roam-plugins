// The composer's call button: calls this chat's agent, or hangs up.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useSyncExternalStore } from "react";
import { calls } from "./call.ts";
import { CallEndIcon, CallIcon } from "./call-icons.tsx";
import { Calls } from "./contract.ts";
import { messages } from "./messages.ts";
import { saidBefore } from "./words.ts";

const NOTHING = [] as const;

export function CallButton({ where }: ComposerButtonProps) {
	const { session, conversation } = where;
	// Before a session exists there is no agent to call.
	return session === undefined || conversation === undefined ? null : (
		<Button conversation={conversation} session={session} />
	);
}

function Button({ session, conversation }: Required<Pick<ComposerButtonProps["where"], "session" | "conversation">>) {
	const { t } = useMessages(messages);
	const { call } = useSyncExternalStore(calls.subscribe, calls.read);
	const server = useHeld(Calls, {}, NOTHING);
	const feed = useHeld(AgentConversation, { session, conversation }, NOTHING);
	// Only for whom calls are, and who may write here.
	if (server.kind !== "ready" || feed.kind !== "ready" || feed.held.can.send === undefined) return null;
	const here = call?.session === session && call.conversation === conversation;
	const label = here ? t("hangUp") : t("call");
	const press = () => {
		if (here) return calls.hangUp();
		// One look: following the view here would draw the button anew with every streamed word.
		const before = async () => {
			const watch = await feed.held.can.read?.view.watch(BACKGROUND_CONTEXT);
			const view = watch?.value as ConversationView | null | undefined;
			await watch?.stop();
			return view ? saidBefore(view) : [];
		};
		void calls.start({ session, conversation }, before, (offer, said) =>
			server.held.plain.dial({ offer, before: [...said] }, BACKGROUND_CONTEXT),
		);
	};
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={label}
						data-voice-call={here ? "on" : "off"}
						density="default"
						disabled={call !== undefined && !here}
						focusableWhenDisabled
						hierarchy={here ? "primary" : "tertiary"}
						onClick={press}
						type="button"
						{...(here ? { semantic: "negative" as const } : {})}
					/>
				}
			>
				{here ? <CallEndIcon /> : <CallIcon />}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup>{here ? label : call === undefined ? t("callTip") : t("onAnother")}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
