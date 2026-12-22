// The small figure in the title bar of every page: the fullest limit of all plans. A press opens the usage page: beside
// the chat while a session shows, else in the main area.
import { ButtonLink } from "@earendil-works/elanor-react";
import { useLinkHref, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type SessionSide, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, type FunctionComponent, useEffect } from "react";
import type { PlanLimits } from "./contract.ts";
import { tightest } from "./limit-names.ts";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";
import styles from "./usage.module.css";
import { openBeside, useUsagePlace } from "./usage-place.ts";
import { semanticOf, useNow, usePlans } from "./use-usage.ts";

/**
 * The figure, for the page's life, and what a session's area renders so the figure can open there: the figure sits
 * outside every session, where `useSessionSide` answers none. They meet in one value of this facet, read at a press.
 */
export function figureParts(): { readonly Figure: ComponentType; readonly InSession: FunctionComponent } {
	const shown: { side: SessionSide | undefined } = { side: undefined };
	return {
		Figure: () => {
			const usage = usePlans();
			if (usage.kind !== "ready" || !usage.held.data.on) return null;
			return <Fullest plans={usage.held.data.plans} sideNow={() => shown.side} />;
		},
		InSession: () => {
			const side = useSessionSide();
			useEffect(() => {
				shown.side = side;
				return () => {
					// Another session may have come first.
					if (shown.side === side) shown.side = undefined;
				};
			}, [side]);
			return null;
		},
	};
}

function Fullest({
	plans,
	sideNow,
}: {
	readonly plans: readonly PlanLimits[];
	readonly sideNow: () => SessionSide | undefined;
}) {
	const { t } = useMessages(messages);
	const linkHref = useLinkHref();
	const now = useNow();
	const page = useUsagePlace()?.page;
	const [fullest] = plans
		.flatMap((plan) => {
			const window = tightest(plan, now);
			return window === undefined ? [] : [{ plan, window }];
		})
		.sort((a, b) => b.window.usedPercent - a.window.usedPercent);
	if (fullest === undefined || page === undefined) return null;
	const { plan, window } = fullest;
	return (
		<TitleBarItem id={usagePlugin.id("figure")}>
			<ButtonLink
				aria-label={t("figureName", plan.plan, t("limit", window), window.usedPercent)}
				className={styles.chip}
				data-usage-figure={semanticOf(window)}
				density="compact"
				hierarchy="tertiary"
				href={linkHref(page.href)}
				onClick={(event) => openBeside(sideNow(), event)}
			>
				<span className={styles[semanticOf(window)]}>{t("figure", plan.plan, window.usedPercent)}</span>
			</ButtonLink>
		</TitleBarItem>
	);
}
