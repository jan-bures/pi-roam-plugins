// The details panel's contract for other plugins' web facets: the sections they add to a session's details card.
// Self-contained (no import from this plugin), as each contributor bundles its own copy; the name matches them.

import { collect, type FacetSelf, type MessageData, plugin, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ComponentType } from "react";

/**
 * A section of a session's details card, drawn between Subagents and Context: `section` its id (`<plugin>.<name>`, one
 * section per id), `title` the small heading over it (undefined: none), `order` its place (the lowest first).
 * `component` returns null while it has nothing to say, and the card then leaves out the whole section, its heading
 * included. It is mounted only while the card is open, so it may start reading when it mounts. The card insets it to the
 * headings' start; a row with a fill of its own may hang out by `--details-row-inset` at each side.
 */
export type DetailsSection = {
	readonly section: string;
	readonly title: MessageData | undefined;
	readonly order: number;
	readonly component: ComponentType<{ readonly session: SessionId }>;
};

/** Every plugin's sections of the details card, by `order`. */
export const DetailsSections = plugin("local.details").registry<readonly DetailsSection[], readonly DetailsSection[]>(
	"sections",
	{ version: 1 },
);

/** Adds a section to the details card; nothing happens in a Pi without the details plugin. */
export function detailsSection(self: FacetSelf, entry: DetailsSection): void {
	collect(self, DetailsSections, [entry]);
}
