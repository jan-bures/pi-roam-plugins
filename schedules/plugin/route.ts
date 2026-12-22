// Where the Schedules screen is, in the address after the page or the chat's tab: the list, a new one, one being edited.
import { checkValue } from "@earendil-works/pi-roam/v1";
import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import { ScheduleId } from "./contract.ts";

export type SchedulesRoute =
	| { readonly kind: "list" }
	| { readonly kind: "new" }
	| { readonly kind: "edit"; readonly id: string };

export const LIST: SchedulesRoute = { kind: "list" };

export const schedulesRoute: RouteShape<SchedulesRoute> = {
	parse: (segments) => {
		const [kind, id, ...rest] = segments;
		if (kind === undefined) return { value: LIST, inner: [] };
		if (kind === "new" && id === undefined) return { value: { kind: "new" }, inner: [] };
		// Anything may be typed into an address.
		return kind === "edit" && rest.length === 0 && checkValue(ScheduleId, id) === undefined
			? { value: { kind: "edit", id: id! }, inner: [] }
			: undefined;
	},
	format: (value) => (value.kind === "list" ? [] : value.kind === "new" ? ["new"] : ["edit", value.id]),
};

/** The screen as a tab beside a session's chat. */
export const SchedulesPane = plugin("local.schedules").sidePart<SchedulesRoute>("pane");
