// The usage page: each plan's limits, what Pi itself used, and the switch that lets Pi read limits. The same screen in
// the coding app's main area (the page thing's view) and as a tab beside a chat (the side entry). It has no title of
// its own: the sidebar's row, the title bar or the tab names it.
import { Button, Text } from "@earendil-works/elanor-react";
import {
	type Action,
	ErrorLine,
	type Held,
	RefreshIcon,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useId, useRef } from "react";
import type { PlanLimits, Usage } from "./contract.ts";
import { messages } from "./messages.ts";
import { PlanCard } from "./plan-card.tsx";
import { Spend } from "./spend.tsx";
import styles from "./usage.module.css";
import { useNow, useOwner, useUsage } from "./use-usage.ts";

type HeldUsage = Held<typeof Usage, readonly ["on", "plans", "since", "hours"]>;

export function UsagePage() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const usage = useUsage();
	return (
		<div className={styles.page} data-usage-page="">
			{owner === false || usage.kind === "unavailable" ? (
				<Text>{t("notYours")}</Text>
			) : usage.kind === "failed" ? (
				<ErrorLine text={usage.error} />
			) : usage.kind === "loading" ? (
				<Text>{t("loading")}</Text>
			) : (
				<Shown held={usage.held} />
			)}
		</div>
	);
}

/** The page as a tab beside a chat: a pane gives a side entry neither padding nor a scroller. */
export function UsagePane() {
	return (
		<div className={styles.pane}>
			<UsagePage />
		</div>
	);
}

function Shown({ held }: { readonly held: HeldUsage }) {
	const { t } = useMessages(messages);
	const { on, plans, since, hours } = held.data;
	const now = useNow();
	const turn = useAction(held);
	const root = useRef<HTMLDivElement>(null);
	// The switch moves as it turns (first while off, last while on): the focus goes with it.
	const turned = useRef(false);
	useEffect(() => {
		if (!turned.current) return;
		turned.current = false;
		root.current?.querySelector<HTMLElement>(`[data-usage-reading="${on}"] [role="switch"]`)?.focus({
			preventScroll: true,
		});
	}, [on]);
	const reading = (
		<Reading
			on={on}
			turn={turn}
			onTurn={(next) => {
				turned.current = true;
				void turn.run((ctx) => held.plain.setOn({ on: next }, ctx));
			}}
		/>
	);
	return (
		<div className={styles.sections} ref={root}>
			{on ? (
				<Limits held={held} now={now} plans={plans} turning={turn.pending} />
			) : (
				<section>
					<RowHeading>{t("limits")}</RowHeading>
					{reading}
				</section>
			)}
			<Spend now={now} rows={hours.rows} since={since} />
			{on ? (
				<section>
					<RowHeading>{t("settings")}</RowHeading>
					{reading}
				</section>
			) : null}
		</div>
	);
}

/** The switch, and exactly what it allows. */
function Reading({
	on,
	turn,
	onTurn,
}: {
	readonly on: boolean;
	readonly turn: Action;
	readonly onTurn: (on: boolean) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div data-usage-reading={on}>
			<RowList>
				<SwitchRow
					checked={on}
					description={on ? t("readLimitsOn") : t("readLimitsOff")}
					disabled={turn.pending}
					label={t("readLimits")}
					onChange={onTurn}
				/>
			</RowList>
			<ErrorLine text={turn.error} />
			<RowNote>
				{t("consentSends")}
				<ul className={styles.addresses}>
					<li>{t("consentClaude")}</li>
					<li>{t("consentCodex")}</li>
					<li>{t("consentOpenCode")}</li>
				</ul>
				{t("consentRest")}
			</RowNote>
		</div>
	);
}

function Limits({
	held,
	plans,
	turning,
	now,
}: {
	readonly held: HeldUsage;
	readonly plans: readonly PlanLimits[];
	readonly turning: boolean;
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	const refresh = useAction(held);
	const id = useId();
	return (
		<section aria-labelledby={id}>
			<div className={styles.head}>
				<div id={id}>
					<RowHeading>{t("limits")}</RowHeading>
				</div>
				<Button
					data-usage-refresh=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<RefreshIcon />}
					onClick={() => void refresh.run((ctx) => held.plain.refresh({}, ctx))}
					pending={refresh.pending}
				>
					{refresh.pending ? t("reading") : t("refresh")}
				</Button>
			</div>
			<ErrorLine text={refresh.error} />
			<Plans now={now} plans={plans} reading={refresh.pending || turning} />
		</section>
	);
}

function Plans({
	plans,
	reading,
	now,
}: {
	readonly plans: readonly PlanLimits[];
	readonly reading: boolean;
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	if (plans.length === 0) return <Text className={styles.muted}>{reading ? t("reading") : t("noPlans")}</Text>;
	// Those with something to show first.
	const ordered = [...plans].sort((a, b) => Number(a.problem === "unsupported") - Number(b.problem === "unsupported"));
	return (
		<div className={styles.plans}>
			{ordered.map((plan) => (
				<PlanCard key={plan.provider} now={now} plan={plan} />
			))}
		</div>
	);
}
