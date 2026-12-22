import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type Static, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	AddThing,
	ConfirmPopover,
	ErrorLine,
	InputRow,
	KeyIcon,
	type MakeProps,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useMakeState,
	useMe,
	useMessages,
	useThings,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { useState } from "react";
import { messages } from "./messages.ts";
import { EVENT_FLOW, EventSourceKind, type SourceInput, validatedUrl } from "./source.ts";

export function EventSourceMake({ onState, prefill }: MakeProps<Static<typeof SourceInput>>) {
	const { t } = useMessages(messages);
	const [raw, setRaw] = useState(prefill?.url ?? "");
	const url = validatedUrl(raw.trim());
	useMakeState(
		onState,
		() =>
			url === undefined
				? { kind: "missing", line: t("sourceMissing") }
				: { kind: "ready", input: { url }, name: new URL(url).host },
		[url, t],
	);
	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<InputRow label={t("sourceUrl")} value={raw} onChange={setRaw} placeholder={t("sourcePlaceholder")} />
			</RowList>
			<RowNote>{t("sourceNote")}</RowNote>
		</Stack>
	);
}

export function EventSourceStatus({ held }: ThingSettingsProps<typeof EventSourceKind>) {
	const { t } = useMessages(messages);
	const signedIn = useWatch(held.can.read?.signedIn);
	return signedIn === undefined ? null : <Text>{t(signedIn ? "signedIn" : "signedOut")}</Text>;
}

export function EventSourceSettings({ thing, held, readOnly }: ThingSettingsProps<typeof EventSourceKind>) {
	const { t } = useMessages(messages);
	const me = useMe();
	const edit = held.can.edit;
	const signedIn = useWatch(held.can.read?.signedIn);
	const url = useWatch(edit?.url);
	const action = useAction(edit);
	if (!url || signedIn === undefined || edit === undefined) return null;
	return (
		<Stack gap="small" align="stretch">
			<RowList>
				<ValueRow label={t("sourceUrl")} value={url} />
			</RowList>
			<RowNote>{t("sourceNote")}</RowNote>
			{!readOnly && me?.kind === "person" && me.owner ? (
				<>
					<SignInForm
						flow={EVENT_FLOW}
						methods={location.protocol === "https:" ? undefined : ["oauth-loopback"]}
						name={new URL(url).host}
						press="row"
						Icon={KeyIcon}
						label={t(signedIn ? "again" : "signIn")}
						forThing={{
							thing,
							start: (method, ctx) =>
								edit.startSignIn({ method: method === "oauth-loopback" ? "oauth-loopback" : "oauth" }, ctx),
						}}
						onDone={(attempt) => void action.run((ctx) => edit.signIn({ attempt }, ctx))}
					/>
					<ErrorLine text={action.error} />
					{signedIn ? (
						<ConfirmPopover
							act={t("signOut")}
							title={t("signOutTitle")}
							text={t("signOutNote")}
							trigger={
								<Button hierarchy="secondary" disabled={action.pending}>
									{t("signOut")}
								</Button>
							}
							onConfirm={async (ctx) => {
								await edit.signOut({}, ctx);
							}}
						/>
					) : null}
				</>
			) : null}
		</Stack>
	);
}

// Always create in Global, not in the session where the tab happens to be open.
export function GlobalSources() {
	const root = useWorkspace(PI_WORKSPACE, ["info"]);
	return root.kind === "ready" ? (
		<Sources pi={root.held.data.info.workspace} />
	) : root.kind === "failed" ? (
		<ErrorLine text={root.error} />
	) : null;
}
function Sources({ pi }: { pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const sources = useThings(pi, { kind: EventSourceKind });
	const [adding, setAdding] = useState(false);
	return (
		<>
			{sources.kind === "ready" && sources.rows.length > 0 ? (
				<RowList>
					{sources.rows.map((row) => (
						<ValueRow
							key={row.thing}
							label={row.name}
							href={links.href({ kind: "thing", workspace: pi, thing: row.thing }, { kind: "settings" })}
						/>
					))}
				</RowList>
			) : null}
			{sources.kind === "failed" ? <ErrorLine text={sources.error} /> : null}
			<div>
				<Button hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
					{t("add")}
				</Button>
			</div>
			{adding ? (
				<AddThing
					workspace={pi}
					start={{ kind: EventSourceKind.name }}
					onClose={() => setAdding(false)}
					onAdded={(made) => {
						setAdding(false);
						if (made.kind === "thing")
							links.open({ kind: "thing", workspace: pi, thing: made.thing }, { kind: "settings" });
					}}
				/>
			) : null}
		</>
	);
}
