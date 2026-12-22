// A copy of the details panel's contract (local.details), so this plugin installs alone: Pi matches the registry by its
// name. Without the details plugin nothing is drawn.

import { collect, type FacetSelf, type MessageData, plugin, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ComponentType } from "react";

export type DetailsSection = {
	readonly section: string;
	readonly title: MessageData | undefined;
	readonly order: number;
	readonly component: ComponentType<{ readonly session: SessionId }>;
};

export const DetailsSections = plugin("local.details").registry<readonly DetailsSection[], readonly DetailsSection[]>(
	"sections",
	{ version: 1 },
);

export function detailsSection(self: FacetSelf, entry: DetailsSection): void {
	collect(self, DetailsSections, [entry]);
}
