// How the page holds the owner's usage: only for an owner, and only while the page is seen, since the server reads
// limits for as long as someone holds it.
import { useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState, useSyncExternalStore } from "react";
import { type LimitWindow, Usage } from "./contract.ts";

const PLANS = ["on", "plans"] as const;
const ALL = ["on", "plans", "since", "hours"] as const;
const PARAMS = {};

function subscribe(changed: () => void): () => void {
	document.addEventListener("visibilitychange", changed);
	return () => document.removeEventListener("visibilitychange", changed);
}

/** Whether the reader is an owner; undefined while it isn't known. */
export function useOwner(): boolean | undefined {
	const me = useMe();
	return me === undefined ? undefined : me.kind === "person" && me.owner;
}

function useParams() {
	const owner = useOwner();
	const seen = useSyncExternalStore(subscribe, () => document.visibilityState === "visible");
	return owner === true && seen ? PARAMS : undefined;
}

/** The plans' limits, for a small figure. */
export function usePlans() {
	return useHeld(Usage, useParams(), PLANS);
}

/** Everything, for the usage page. */
export function useUsage() {
	return useHeld(Usage, useParams(), ALL);
}

/** The time now, to half a minute. */
export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

/** How a limit is marked: from 80% a warning, from 95% as good as gone (as the composer marks a full context). */
export function semanticOf({ usedPercent }: LimitWindow): "neutral" | "warning" | "negative" {
	return usedPercent < 80 ? "neutral" : usedPercent < 95 ? "warning" : "negative";
}
