// Where runs go: a place to make sessions in, or one session. The command menu lists them, found by typing.

import { type KindName, PI_WORKSPACE, Pi, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	CheckIcon,
	PickRow,
	RowNote,
	useKindIcon,
	useMessages,
	useNames,
	useRolePlaces,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandGroup,
	CommandItem,
	useCommandMenuQuery,
	useOpenCommandMenu,
} from "@earendil-works/pi-roam/v1/web/commands";
import type { Target } from "./contract.ts";
import { messages } from "./messages.ts";

type Kind = Target["kind"];
const INFO = ["info"] as const;
const MAKES_SESSION = { makes: SessionWorkspace } as const;
const ANY = {} as const;

export function TargetRows({
	here,
	kind,
	target,
	onKind,
	onTarget,
}: {
	/** The session whose chat this is beside. */
	readonly here: SessionId | undefined;
	readonly kind: Kind;
	readonly target: Target | undefined;
	readonly onKind: (kind: Kind) => void;
	readonly onTarget: (target: Target) => void;
}) {
	const { t } = useMessages(messages);
	const open = useOpenCommandMenu();
	const chosen = target === undefined ? undefined : target.kind === "new" ? target.workspace : target.session;
	return (
		<>
			<PickRow
				data={{ "data-schedule-where": kind }}
				label={t("where")}
				onPick={onKind}
				options={[
					{ value: "new", label: t("whereNew") },
					{ value: "session", label: t("whereSession") },
				]}
				value={kind}
			/>
			<ValueRow
				data={{ "data-schedule-target": chosen ?? "" }}
				label={t(kind === "new" ? "place" : "session")}
				onChoose={() =>
					open?.({
						title: t(kind === "new" ? "pickPlace" : "pickSession"),
						page: <TargetPage chosen={chosen} kind={kind} onTarget={onTarget} />,
					})
				}
				value={
					chosen === undefined ? (
						t("choose")
					) : chosen === here ? (
						t("thisSession")
					) : (
						<TargetName workspace={chosen} />
					)
				}
			/>
			<li>
				<RowNote>{t(kind === "new" ? "modelNote" : "sessionNote")}</RowNote>
			</li>
		</>
	);
}

function TargetName({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useWorkspace(workspace, INFO);
	if (held.kind === "loading") return null;
	if (held.kind !== "ready") return <>{t("hidden")}</>;
	const { kind, name } = held.held.data.info;
	return <>{kind === Pi.name ? t("noProject") : names.place(kind, name)}</>;
}

function TargetPage({
	kind,
	chosen,
	onTarget,
}: {
	readonly kind: Kind;
	readonly chosen: WorkspaceId | undefined;
	readonly onTarget: (target: Target) => void;
}) {
	const { t } = useMessages(messages);
	const held = useRolePlaces(PI_WORKSPACE, kind === "new" ? MAKES_SESSION : ANY);
	const names = useNames();
	const iconOf = useKindIcon();
	const query = useCommandMenuQuery();
	const title = messages.message(kind === "new" ? "pickPlace" : "pickSession");
	if (held.kind !== "ready") return <CommandGroup title={title}>{null}</CommandGroup>;
	const nameOf = (row: { kind: KindName; name: string }) =>
		row.kind === Pi.name ? t("noProject") : names.place(row.kind, row.name);
	const shown = held.rows
		.filter((row) => kind === "new" || row.kind === SessionWorkspace.name)
		.map((row) => {
			const path = row.path
				.slice(1, -1)
				.map((step) => step.name)
				.join(" › ");
			const name = nameOf(row);
			return { ...row, name, hint: path, score: rankLabel(query, path === "" ? name : `${path} › ${name}`) };
		})
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score || `${a.hint}${a.name}`.localeCompare(`${b.hint}${b.name}`));
	return (
		<CommandGroup title={title}>
			{shown.map((row) => (
				<CommandItem
					hint={row.hint}
					icon={row.workspace === chosen ? CheckIcon : iconOf(row.kind)}
					key={row.workspace}
					onPick={() =>
						onTarget(
							kind === "new"
								? { kind, workspace: row.workspace }
								: { kind, session: row.workspace as WorkspaceId as SessionId },
						)
					}
					title={row.name}
				/>
			))}
		</CommandGroup>
	);
}
