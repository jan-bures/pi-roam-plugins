// The details' content, the same in the card, the popover, the sheet and the side view: Pi's own sections and those
// other plugins contribute, between Subagents and Context. A section whose content draws nothing is left out by the
// stylesheet, its heading and divider with it, so no section has to say beforehand whether it has something to say.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useMessages, useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { Component, type ReactNode, useId } from "react";
import { DetailsSections } from "./contract.web.ts";
import styles from "./details.module.css";
import { useFigures } from "./figures.tsx";
import { GitRows } from "./git.tsx";
import { LocationRows } from "./location.tsx";
import { messages } from "./messages.ts";
import { SubagentRows } from "./subagents.tsx";

type Shown = { readonly session: SessionId; readonly conversation: ConversationKey };

export function DetailsPanel({ session, conversation }: Shown) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const added = useRegistry(DetailsSections) ?? [];
	return (
		<div className={styles.panel}>
			<Section name="location">
				<LocationRows conversation={conversation} session={session} />
			</Section>
			<Section name="git">
				<GitRows conversation={conversation} session={session} />
			</Section>
			<Section name="subagents" title={t("subagents")}>
				<SubagentRows session={session} />
			</Section>
			{added.map(({ section, title, component: Added }) => (
				<Section added key={section} name={section} title={title && text(title)}>
					<Guard name={section}>
						<Added session={session} />
					</Guard>
				</Section>
			))}
			<Section name="context">
				<ContextRow conversation={conversation} session={session} />
			</Section>
		</div>
	);
}

/** The details as a view of the session's area. */
export function DetailsView({ session, conversation }: SidePartProps<undefined>) {
	return (
		<div className={styles.view} data-details="view">
			<DetailsPanel conversation={conversation} session={session} />
		</div>
	);
}

function Section({
	name,
	title,
	added = false,
	children,
}: {
	readonly name: string;
	/** Another plugin's content, which brings no inset of its own. */
	readonly added?: boolean;
	readonly title?: string | undefined;
	readonly children: ReactNode;
}) {
	const heading = useId();
	return (
		<section
			aria-labelledby={title === undefined ? undefined : heading}
			className={styles.section}
			data-details-section={name}
		>
			{title === undefined ? null : (
				<h3 className={styles.heading} id={heading}>
					{title}
				</h3>
			)}
			<div className={added ? `${styles.body} ${styles.added}` : styles.body}>{children}</div>
		</section>
	);
}

/** The composer's own figures (`figures.tsx`): the context's use of the model's window, the cache and the cost. */
function ContextRow({ session, conversation }: Shown) {
	const { t } = useMessages(messages);
	const figures = useFigures(session, conversation);
	if (figures === undefined || figures === null) return null;
	return (
		<div className={styles.context}>
			<span className={styles.contextLabel}>{t("context")}</span>
			{figures}
		</div>
	);
}

/** Another plugin's section that fails to draw leaves the card without it, never the session without its view. */
class Guard extends Component<{ readonly name: string; readonly children: ReactNode }, { readonly failed: boolean }> {
	override state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	override componentDidCatch(error: unknown) {
		console.error(`details: section ${this.props.name} failed`, error);
	}

	override render() {
		return this.state.failed ? null : this.props.children;
	}
}
