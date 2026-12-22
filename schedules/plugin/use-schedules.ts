// The schedules a person manages, read again whenever the server says one changed.
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { type PlainAccess, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { type Schedule, ScheduleBook, SchedulesPlace } from "./contract.ts";

/** The server's object as a person's page calls it. */
export type Book = PlainAccess<typeof ScheduleBook>;

export type Schedules =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string | undefined }
	| { readonly kind: "ready"; readonly book: Book; readonly rows: readonly Schedule[] | undefined };

const REVISION = ["revision"] as const;

export function useSchedules(): Schedules & { readonly error?: string | undefined } {
	const hold = useHeld(ScheduleBook, {}, REVISION);
	const book = hold.kind === "ready" ? hold.held.plain : undefined;
	const revision = hold.kind === "ready" ? hold.held.data.revision : undefined;
	const read = useAction(book);
	const [rows, setRows] = useState<readonly Schedule[]>();
	const load = useEffectEvent(() => read.overlap((ctx) => book!.list({}, ctx)));
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision says the list changed.
	useEffect(() => {
		if (book === undefined) return;
		let current = true;
		void load().then((result) => {
			// An older answer never replaces a newer one.
			if (current && result.kind === "done") setRows(result.value);
		});
		return () => {
			current = false;
		};
	}, [revision, book]);
	if (hold.kind === "loading") return { kind: "loading" };
	if (book === undefined) return { kind: "failed", error: hold.kind === "failed" ? hold.error : undefined };
	return { kind: "ready", book, rows, error: read.error };
}

const THING = ["thing"] as const;

/** The page's thing; undefined while it isn't known. */
export function useSchedulesThing(): ThingId | undefined {
	const hold = useHeld(SchedulesPlace, {}, THING);
	const thing = hold.kind === "ready" ? hold.held.data.thing : "";
	return thing === "" ? undefined : thing;
}
