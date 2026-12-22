// What Pi itself used, from its conversations' ledgers: a range's total, per model and per day.
import { SegmentedControl, Table } from "@earendil-works/elanor-react";
import { RowHeading, RowNote, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Fragment, type ReactNode, useId, useMemo, useState } from "react";
import type { SpendRow } from "./contract.ts";
import { messages } from "./messages.ts";
import { type ModelTotal, totalsOf } from "./spend-totals.ts";
import styles from "./usage.module.css";

const RANGES = [
	["1", 1, "range24"],
	["7", 7, "range7"],
	["30", 30, "range30"],
] as const;
type Range = (typeof RANGES)[number][0];

export function Spend({
	rows,
	since,
	now,
}: {
	readonly rows: readonly SpendRow[];
	readonly since: number;
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	const [range, setRange] = useState<Range>("7");
	const days = RANGES.find(([value]) => value === range)![1];
	const totals = useMemo(() => totalsOf(rows, days, now), [rows, days, now]);
	return (
		<section aria-labelledby={id} data-usage-spend="">
			<div className={styles.head}>
				<div id={id}>
					<RowHeading>{t("spend")}</RowHeading>
				</div>
				<SegmentedControl.Root
					aria-label={t("range")}
					density="compact"
					onValueChange={([next]) => next !== undefined && setRange(next)}
					value={[range]}
				>
					{RANGES.map(([value, , label]) => (
						<SegmentedControl.Item key={value} value={value}>
							{t(label)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
			<RowNote>
				{t("spendNote")}
				{since === 0 ? null : ` ${t("since", since, now)}`}
			</RowNote>
			{totals.models.length === 0 ? (
				<RowNote>{t("nothingUsed")}</RowNote>
			) : (
				<div className={styles.tables}>
					<Totals caption={t("byModel")} first={t("model")}>
						{totals.models.map((model) => (
							<Line key={model.key} total={model}>
								<ModelName total={model} />
							</Line>
						))}
						<Line strong total={totals}>
							{t("total")}
						</Line>
					</Totals>
					<Totals caption={t("byDay")} first={t("day")}>
						{totals.days.map(({ day, models }) => (
							<Fragment key={day}>
								<Line strong total={totalOf(models)}>
									{t("dayName", day)}
								</Line>
								{models.map((model) => (
									<Line key={model.key} total={model}>
										<span className={styles.nested}>
											<ModelName total={model} />
										</span>
									</Line>
								))}
							</Fragment>
						))}
					</Totals>
				</div>
			)}
		</section>
	);
}

type Amount = Pick<ModelTotal, "tokens" | "cost">;

function totalOf(models: readonly Amount[]): Amount {
	return models.reduce((sum, { tokens, cost }) => ({ tokens: sum.tokens + tokens, cost: sum.cost + cost }), {
		tokens: 0,
		cost: 0,
	});
}

function Totals({
	caption,
	first,
	children,
}: {
	readonly caption: string;
	readonly first: string;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<Table.Container>
			<Table.Root aria-label={caption}>
				<Table.Head>
					<Table.Row>
						<Table.HeaderCell scope="col">{first}</Table.HeaderCell>
						<Table.HeaderCell align="end" scope="col">
							{t("tokens")}
						</Table.HeaderCell>
						<Table.HeaderCell align="end" scope="col">
							{t("cost")}
						</Table.HeaderCell>
					</Table.Row>
				</Table.Head>
				<Table.Body>{children}</Table.Body>
			</Table.Root>
		</Table.Container>
	);
}

function Line({
	total,
	strong = false,
	children,
}: {
	readonly total: Amount;
	readonly strong?: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<Table.Row className={strong ? styles.strong : undefined}>
			<Table.HeaderCell className={styles.name} scope="row">
				{children}
			</Table.HeaderCell>
			<Table.Cell align="end">{t("tokenCount", total.tokens)}</Table.Cell>
			<Table.Cell align="end">{t("money", total.cost)}</Table.Cell>
		</Table.Row>
	);
}

function ModelName({ total }: { readonly total: ModelTotal }) {
	const { t } = useMessages(messages);
	return (
		<>
			{total.tool ? t("tool", total.model) : total.model}
			{total.name === "" ? null : <span className={styles.muted}> {total.name}</span>}
		</>
	);
}
