// The section in the session details panel: a row per plan with its fullest limit, this session's own plan first.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useLinkHref, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { tightest } from "./limit-names.ts";
import { messages } from "./messages.ts";
import styles from "./usage.module.css";
import { openBeside, useUsagePlace } from "./usage-place.ts";
import { semanticOf, useNow, usePlans } from "./use-usage.ts";

const MODEL = ["model"] as const;

export function DetailsLimits({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const linkHref = useLinkHref();
	const now = useNow();
	const side = useSessionSide();
	const page = useUsagePlace()?.page;
	const usage = usePlans();
	const agent = useSessionAgent(session, MODEL);
	if (usage.kind !== "ready" || !usage.held.data.on) return null;
	const own = agent.kind === "ready" ? agent.held.data.model?.provider : undefined;
	const rows = usage.held.data.plans
		.flatMap((plan) => {
			const window = tightest(plan, now);
			return window === undefined ? [] : [{ plan, window }];
		})
		.sort((a, b) => Number(b.plan.provider === own) - Number(a.plan.provider === own));
	if (rows.length === 0 || page === undefined) return null;
	return (
		<ul className={styles.details} data-usage-details="">
			{rows.map(({ plan, window }) => (
				<li key={plan.provider}>
					<a className={styles.detailsRow} href={linkHref(page.href)} onClick={(event) => openBeside(side, event)}>
						<span className={styles.detailsPlan}>{plan.plan}</span>
						<span className={styles.detailsLimit}>{t("limit", window)}</span>
						<span className={`${styles.figure} ${styles[semanticOf(window)]}`}>
							{t("percent", window.usedPercent)}
						</span>
					</a>
				</li>
			))}
		</ul>
	);
}
