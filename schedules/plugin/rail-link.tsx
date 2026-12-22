// The page's link in the coding app's rail, under Search, pressed while the page is what the main area shows. The rail
// lists the page itself among Global's things; the link stands in only where it doesn't: with the things switched off,
// or a rail that starts below Global.
import { ButtonLink } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, useLinks, useMessages, usePageView, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { messages } from "./messages.ts";
import { useSchedulesThing } from "./use-schedules.ts";

const INFO = ["info"] as const;

export function RailLink({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = usePageView();
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const thing = useSchedulesThing();
	if (thing === undefined || pi.kind !== "ready") return null;
	const { workspace } = pi.held.data.info;
	if (model.thingsShown !== "none" && model.root === workspace) return null;
	const focus = page.kind === "app" ? page.focus : page.kind === "target" ? page.target : null;
	const shown = focus?.kind === "thing" && focus.thing === thing;
	return (
		<ButtonLink
			aria-current={shown ? "page" : undefined}
			// The rail's own look for a pressed action goes by this.
			aria-pressed={shown}
			data-schedules-rail=""
			hierarchy="tertiary"
			href={links.href({ kind: "thing", workspace, thing })}
			iconStart={<CalendarMonthIcon />}
		>
			{t("title")}
		</ButtonLink>
	);
}
