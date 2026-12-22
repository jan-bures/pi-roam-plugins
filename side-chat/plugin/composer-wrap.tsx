// Taking `/btw` at the send. The transcript offers no place to add a composer command, so the `Composer` token is
// replaced by the composer that was there before with its `send` wrapped: Enter, the Send button, its menu and a send
// that waited for an upload all go through that one function, so none can slip past to the main agent.

import { contribute, type FacetHost, type PiRoamPrincipal, uuidv7 } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComponentEntry } from "@earendil-works/pi-roam/v1/web/kit";
import {
	Composer,
	type ComposerHandle,
	type ComposerProps,
	Transcript,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useCallback } from "react";
import { chatComposer, composerShown } from "./composers.ts";
import { SideChats } from "./contract.ts";
import { SideChatPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { sideChatPlugin } from "./plugin.ts";
import { sideAsked } from "./side-command.ts";

const NO_READ = [] as const;

export function wrapComposer(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, sideChatPlugin.id("composer"), (self) => {
		const components = self.registry(Components);
		const entries = self.writable<readonly ComponentEntry[]>([]);
		self.contribute(Components, entries);
		let wrapped: unknown;
		let own: unknown;
		let transcript: unknown;
		self.on(components, ({ value }) => {
			const composer = value?.get(Composer.name)?.value.component;
			const drawn = value?.get(Transcript.name)?.value.component;
			if (composer === undefined) return;
			// The transcript plugin's code was replaced while the page is open: step aside once, to find its new composer.
			if (transcript !== undefined && drawn !== transcript) {
				transcript = drawn;
				wrapped = undefined;
				own = undefined;
				entries.set([]);
				return;
			}
			transcript = drawn;
			if (composer === own || composer === wrapped) return;
			wrapped = composer;
			// The registry keeps components without their props' type; this one is the `Composer` token's.
			const wrap = withSideCommand(composer as unknown as ComponentType<ComposerProps>);
			own = wrap;
			entries.set([componentOf(Composer, wrap, { replaces: true })]);
		});
	});
}

function withSideCommand(Inner: ComponentType<ComposerProps>): ComponentType<ComposerProps> {
	return function SideCommandComposer(props: ComposerProps) {
		const { t } = useMessages(messages);
		const { session, conversation } = props.where;
		const side = useSessionSide();
		const hold = useHeld(SideChats, session === undefined ? undefined : { session }, NO_READ);
		const { draft, ref } = props;
		const own = session !== undefined && conversation !== undefined && draft === chatComposer(session, conversation);
		const handled = useCallback(
			(handle: ComposerHandle | null) => {
				if (handle === null) return;
				const given = typeof ref === "function" ? ref(handle) : undefined;
				if (ref !== null && typeof ref === "object") ref.current = handle;
				const gone = own ? composerShown(draft, handle) : undefined;
				return () => {
					gone?.();
					if (typeof given === "function") given();
					else if (typeof ref === "function") ref(null);
					else if (ref !== null && typeof ref === "object") ref.current = null;
				};
			},
			[draft, own, ref],
		);
		const send: ComposerProps["send"] = async (parts, how, ctx, handOver) => {
			const asked = sideAsked(parts);
			if (asked === undefined) return props.send(parts, how, ctx, handOver);
			// Each refusal puts the message back in the field with these words.
			if (session === undefined || conversation === undefined) throw new Error(t("needsSession"));
			if (side === undefined) throw new Error(t("needsArea"));
			if (asked.length === 0) return side.open(SideChatPane, undefined);
			if (hold.kind === "loading") throw new Error(t("loading"));
			const chats = hold.kind === "ready" ? hold.held.can.send : undefined;
			if (chats === undefined) throw new Error(t("unavailable"));
			const opened = await chats.open({ from: conversation, parts: [...asked], requestId: uuidv7() }, ctx);
			side.open(SideChatPane, opened.conversation);
		};
		return <Inner {...props} ref={handled} send={send} />;
	};
}
