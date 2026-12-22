// The page's link under Search in the coding app's rail, only where the rail doesn't list the page itself: it lists
// Pi's things with a view (its default), unless the person hid things or the rail starts at a place below Pi.
import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MonitoringIcon, useLinkHref, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentProps } from "react";
import { UsagePageKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./usage.module.css";
import { type UsagePlace, useUsagePlace } from "./usage-place.ts";

type Rail = ComponentProps<CodingRailSection["component"]>["model"];

export function RailLink({ root, model }: ComponentProps<CodingRailSection["component"]>) {
	const place = useUsagePlace();
	if (place?.page === undefined || (model.thingsShown !== "none" && root === place.pi)) return null;
	return <Shown model={model} page={place.page} pi={place.pi} />;
}

function Shown({
	model,
	pi,
	page,
}: {
	readonly model: Rail;
	readonly pi: WorkspaceId;
	readonly page: NonNullable<UsagePlace["page"]>;
}) {
	const { t } = useMessages(messages);
	const linkHref = useLinkHref();
	const selected = model.state.useSelected(rowOf(pi, page.thing));
	return (
		<ButtonLink
			aria-current={selected ? "page" : undefined}
			className={selected ? styles.shown : undefined}
			data-usage-rail-link=""
			hierarchy="tertiary"
			href={linkHref(page.href)}
			iconStart={<MonitoringIcon />}
		>
			{t("title")}
		</ButtonLink>
	);
}

/** The page as a row of the rail, which says whether it is what the main area shows. */
function rowOf(pi: WorkspaceId, thing: UsagePlaceThing): RailRow {
	return {
		kind: "thing",
		workspace: pi,
		thing,
		thingKind: UsagePageKind.name,
		name: "",
		from: null,
		letIn: true,
		shares: false,
		places: false,
		fixed: true,
		kept: false,
		hidden: false,
		path: [pi],
	};
}

type UsagePlaceThing = NonNullable<UsagePlace["page"]>["thing"];
