// One plan: a bar per limit, when it was read, and why there is nothing newer.
import { Meter } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import type { LimitWindow, PlanLimits } from "./contract.ts";
import { isCurrent } from "./limit-names.ts";
import { messages } from "./messages.ts";
import styles from "./usage.module.css";
import { semanticOf } from "./use-usage.ts";

export function PlanCard({ plan, now }: { readonly plan: PlanLimits; readonly now: number }) {
	const { t } = useMessages(messages);
	const id = useId();
	const why = useWhy(plan, now);
	return (
		<section aria-labelledby={id} className={styles.plan} data-usage-plan={plan.plan}>
			<div className={styles.head}>
				<h4 className={styles.planName} id={id}>
					{plan.plan}
					{plan.name === plan.plan ? null : <span className={styles.muted}> {plan.name}</span>}
				</h4>
				{plan.problem === "unsupported" ? null : (
					<span className={styles.muted}>
						{plan.readAt === undefined ? t("notRead") : t("read", plan.readAt, now)}
					</span>
				)}
			</div>
			{why === undefined ? null : (
				<p className={plan.problem === "unsupported" ? styles.muted : styles.problem} data-usage-problem="">
					{why}
				</p>
			)}
			{plan.windows.map((window) => (
				<Limit key={window.id} now={now} window={window} />
			))}
		</section>
	);
}

function Limit({ window, now }: { readonly window: LimitWindow; readonly now: number }) {
	const { t } = useMessages(messages);
	const current = isCurrent(window, now);
	const semantic = current ? semanticOf(window) : "neutral";
	const state = window.usedPercent >= 100 ? t("full") : semantic === "neutral" ? undefined : t("almost");
	const used = t("used", window.usedPercent);
	return (
		<Meter.Root
			className={styles.limit}
			data-usage-limit={semantic}
			getAriaValueText={() => used}
			semantic={semantic}
			value={current ? window.usedPercent : 0}
		>
			<span className={styles.line}>
				<Meter.Label>{t("limit", window)}</Meter.Label>
				{current ? (
					<span className={styles.figure}>
						{used}
						{state === undefined ? null : <strong className={styles[semantic]}> · {state}</strong>}
					</span>
				) : null}
			</span>
			<Meter.Track>
				<Meter.Indicator />
			</Meter.Track>
			<span className={styles.muted}>
				{window.resetsAt === undefined ? t("noReset") : current ? t("resets", window.resetsAt, now) : t("hasReset")}
			</span>
		</Meter.Root>
	);
}

/** Why `plan` has no fresh limits, in words. */
function useWhy({ problem, status = 0, retryAt }: PlanLimits, now: number): string | undefined {
	const { t } = useMessages(messages);
	switch (problem) {
		case undefined:
			return undefined;
		case "unsupported":
			return t("unsupported");
		case "refused":
		case "failed":
			return t("unavailable", t(problem, status));
		case "rateLimited":
			return t("unavailable", t("rateLimited", retryAt ?? now, now));
		default:
			return t("unavailable", t(problem));
	}
}
