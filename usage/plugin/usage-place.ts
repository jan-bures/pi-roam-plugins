// Where the usage page opens: from a session as a tab beside its chat, never leaving it; elsewhere in the coding app's
// main area, by the address of the page's one thing in Pi.
import { PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { plugin, useLinks, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import type { MouseEvent } from "react";
import { UsagePageKind } from "./contract.ts";

/** The page as a tab beside a chat. */
export const UsagePaneEntry = plugin("local.usage").sidePart<undefined>("page");

const INFO = ["info"] as const;
const HERE = { kind: UsagePageKind, from: "here" } as const;
const IN_CODING = { kind: "app", app: CodingApp } as const;

export type UsagePlace = {
	readonly pi: WorkspaceId;
	/** The page's thing; undefined for a reader who may not see it. */
	readonly page: { readonly thing: ThingId; readonly href: string } | undefined;
};

/** Pi and the page's place in it, from the reader's own list of Pi's things; undefined while they load. */
export function useUsagePlace(): UsagePlace | undefined {
	const info = useWorkspace(PI_WORKSPACE, INFO);
	const things = useThings(PI_WORKSPACE, HERE);
	const links = useLinks();
	if (info.kind !== "ready" || things.kind === "loading") return undefined;
	const pi = info.held.data.info.workspace;
	const thing = things.kind === "ready" ? things.rows[0]?.thing : undefined;
	if (thing === undefined) return { pi, page: undefined };
	return { pi, page: { thing, href: links.href({ kind: "thing", workspace: pi, thing }, IN_CODING) } };
}

/** A plain press on a link to the page opens it in `side` instead, where there is one; a new tab stays a new tab. */
export function openBeside(side: SessionSide | undefined, event: MouseEvent): void {
	if (side === undefined || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
		return;
	event.preventDefault();
	side.open(UsagePaneEntry);
}
