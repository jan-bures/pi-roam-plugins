// The browser's side with the page closed: a service worker of its own, beside Pi's (which keeps the app for offline
// starts and stays as it is). Its scope is only the folder it is served from, so it controls no page.

import { alertsPlugin } from "./plugin.ts";

/** The worker's folder, its scope. */
export const WORKER_SCOPE = `${alertsPlugin.route("push")}/`;

export const WORKER_PATH = `${WORKER_SCOPE}worker.js`;

/** What the worker asks an open page: to go to `path`. The page answers on the port once it does. */
export const OPEN_MESSAGE = alertsPlugin.id("open");

/** What a push carries, encrypted. */
export type Payload = {
	readonly title: string;
	readonly body: string;
	/** Where a tap goes, on this Pi. */
	readonly path: string;
	/** Alerts of one tag replace each other. */
	readonly tag: string;
};

export const WORKER_SOURCE = `
self.addEventListener("install", () => self.skipWaiting());

// Chrome on macOS can silently update a tagged notification even with renotify. Let the browser assign a fresh id,
// and close earlier alerts of this tag only once the new one is shown.
const show = async (alert) => {
	const tag = alert.tag || "pi";
	let earlier = [];
	try { earlier = await self.registration.getNotifications(); }
	catch { console.warn("Alerts: could not list earlier notifications"); }
	await self.registration.showNotification(alert.title || "Pi", {
		body: alert.body || "",
		icon: "/icons/icon-192.png",
		data: { path: alert.path, tag },
	});
	for (const one of earlier) if ((one.data?.tag || one.tag) === tag) one.close();
};

// Two pushes arriving together must not both see the same set of earlier alerts.
let showing = Promise.resolve();
self.addEventListener("push", (event) => {
	let alert = {};
	try { alert = event.data.json(); } catch {}
	showing = showing.catch(() => {}).then(() => show(alert));
	event.waitUntil(showing);
});

const go = (client, path) => new Promise((resolve) => {
	const { port1, port2 } = new MessageChannel();
	const timer = setTimeout(() => resolve(false), 700);
	port1.onmessage = () => { clearTimeout(timer); resolve(true); };
	client.postMessage({ type: ${JSON.stringify(OPEN_MESSAGE)}, path }, [port2]);
});

const open = async (path) => {
	const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
	windows.sort((a, b) => Number(b.focused) - Number(a.focused));
	// A tap allows one focus or one new window, so a page says it is there before it is focused.
	for (const client of windows) if (await go(client, path)) return client.focus();
	return self.clients.openWindow(path);
};

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const path = (event.notification.data || {}).path;
	event.waitUntil(open(typeof path === "string" && /^\\/(?![\\/\\\\])/.test(path) ? path : "/"));
});
`;
