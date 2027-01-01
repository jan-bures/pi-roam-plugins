// What every open page does for alerts, drawing nothing: it says which session its person is looking at, tells the
// server this browser is still theirs, and goes where a tapped alert leads.

import { BACKGROUND_CONTEXT, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Held, navigate, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { dropOld, markOf, oldSubscription, refreshWorker, subscribe, subscription } from "./browser.ts";
import { Alerts, Watching } from "./contract.ts";
import { OPEN_MESSAGE } from "./service-worker.ts";

const NOTHING = [] as const;
const DEVICES = ["devices"] as const;

export function AlertsHold() {
	useWatching();
	useSeen();
	useOpened();
	return null;
}

/** Holds `Watching` for the workspace on screen, only while the page itself is. */
function useWatching(): void {
	const route = useRoute();
	const visible = useSyncExternalStore(onVisibility, isVisible);
	const workspace: WorkspaceId | undefined =
		route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
	useHeld(Watching, visible && workspace !== undefined ? { workspace } : undefined, NOTHING);
}

function onVisibility(changed: () => void): () => void {
	document.addEventListener("visibilitychange", changed);
	return () => document.removeEventListener("visibilitychange", changed);
}

function isVisible(): boolean {
	return document.visibilityState === "visible";
}

function useSeen(): void {
	const hold = useHeld(Alerts, {}, DEVICES);
	const mine = hold.kind === "ready" ? hold.held : undefined;
	const seen = mine?.plain.seen;
	const start = useEffectEvent(async () => {
		if (mine === undefined) return;
		await moveToApp(mine);
		const own = await subscription();
		if (own === undefined) return;
		await refreshWorker();
		await mine.plain.seen({ endpoint: own.endpoint }, BACKGROUND_CONTEXT);
	});
	useEffect(() => {
		// Offline, or signed out meanwhile: the next page start tells it.
		if (seen !== undefined) void start().catch(() => {});
	}, [seen]);
}

/** Once in Pi's app on Android: this device signs up again with the app's own worker, and its old row goes. */
async function moveToApp({ data, plain }: Held<typeof Alerts, typeof DEVICES>): Promise<void> {
	const old = await oldSubscription();
	if (old === undefined) return;
	const mark = await markOf(old);
	const row = data.devices.find((one) => one.mark === mark);
	// Another person's in this browser, or removed: not this person's to turn on.
	if (row === undefined) return;
	await plain.add(await subscribe(await plain.key({}, BACKGROUND_CONTEXT)), BACKGROUND_CONTEXT);
	await plain.remove({ device: row.device }, BACKGROUND_CONTEXT);
	// Last, so that a move cut off before is made again at the next start.
	await dropOld();
}

function useOpened(): void {
	useEffect(() => {
		if (!("serviceWorker" in navigator)) return;
		const opened = ({ data, ports }: MessageEvent) => {
			if (data?.type !== OPEN_MESSAGE || typeof data.path !== "string") return;
			// Only a path of this Pi's own.
			if (new URL(data.path, window.location.origin).origin !== window.location.origin) return;
			ports[0]?.postMessage(true);
			navigate(data.path);
		};
		navigator.serviceWorker.addEventListener("message", opened);
		navigator.serviceWorker.startMessages();
		return () => navigator.serviceWorker.removeEventListener("message", opened);
	}, []);
}
