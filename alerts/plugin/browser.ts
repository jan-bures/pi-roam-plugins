// This browser's side of push: whether it can, its subscription, and signing it up. Nothing here asks for permission
// but `subscribe`, which only a press calls.

import type { NewDevice } from "./contract.ts";
import { APP, WORKER_PATH, WORKER_SCOPE } from "./service-worker.ts";

/** Whether this browser can get alerts, and why not. */
export type Support = "yes" | "insecure" | "blocked" | "iphone" | "unsupported";

export function support(): Support {
	if (!window.isSecureContext) return "insecure";
	if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)
		return Notification.permission === "denied" ? "blocked" : "yes";
	// Safari on a phone has push only in an app on the Home Screen. An iPad says it is a Mac, one with touch.
	const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (isMac() && navigator.maxTouchPoints > 1);
	return apple && !window.matchMedia("(display-mode: standalone)").matches ? "iphone" : "unsupported";
}

function isMac(): boolean {
	return /Macintosh/.test(navigator.userAgent);
}

/** The alerts' worker for `scope`. Where there is none, the browser answers with Pi's own. */
async function workerFor(scope: string): Promise<ServiceWorkerRegistration | undefined> {
	const found = await navigator.serviceWorker.getRegistration(scope);
	return found !== undefined && new URL(found.scope).pathname === scope ? found : undefined;
}

/** What the worker's addresses begin with: `APP` in Pi's app on Android, and in a tab once the app has its worker. */
async function front(): Promise<string> {
	const inApp = window.location.pathname.startsWith(`${APP}/`);
	return inApp || (await workerFor(APP + WORKER_SCOPE)) !== undefined ? APP : "";
}

async function register(): Promise<ServiceWorkerRegistration> {
	const at = await front();
	return navigator.serviceWorker.register(at + WORKER_PATH, { scope: at + WORKER_SCOPE });
}

/** This browser's subscription; `undefined`: none, or no permission any more. */
export async function subscription(): Promise<PushSubscription | undefined> {
	if (support() !== "yes" || Notification.permission !== "granted") return undefined;
	const registration = await workerFor((await front()) + WORKER_SCOPE);
	return (await registration?.pushManager.getSubscription()) ?? undefined;
}

/** In Pi's app on Android: the subscription from before the app had a worker of its own. */
export async function oldSubscription(): Promise<PushSubscription | undefined> {
	if (support() !== "yes" || Notification.permission !== "granted" || (await front()) === "") return undefined;
	return (await (await workerFor(WORKER_SCOPE))?.pushManager.getSubscription()) ?? undefined;
}

/** Ends what `oldSubscription` found, and its worker. */
export async function dropOld(): Promise<void> {
	const old = await workerFor(WORKER_SCOPE);
	await (await old?.pushManager.getSubscription())?.unsubscribe();
	await old?.unregister();
}

/** The mark of a subscription, as the server's rows carry it. */
export async function markOf({ endpoint }: PushSubscription): Promise<string> {
	return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
}

/** Fetches the worker again, so a change of the plugin reaches it. */
export async function refreshWorker(): Promise<void> {
	await register();
}

/** Signs this browser up with the server's `key`; permission is granted already. */
export async function subscribe(key: string): Promise<NewDevice> {
	const registration = await register();
	await active(registration);
	const before = await registration.pushManager.getSubscription();
	const applicationServerKey = bytesOf(key);
	const kept = before?.options.applicationServerKey;
	// One made for another key (the server lost its own) takes no push of this server's.
	const usable = kept !== undefined && kept !== null && base64url(kept) === key;
	if (before !== null && !usable) await before.unsubscribe();
	const made =
		before !== null && usable
			? before
			: await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
	const { endpoint, keys } = made.toJSON();
	return { endpoint: endpoint ?? "", p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "", name: browserName() };
}

function active(registration: ServiceWorkerRegistration): Promise<void> {
	const worker = registration.installing ?? registration.waiting;
	if (registration.active !== null || worker === null) return Promise.resolve();
	return new Promise((resolve, reject) => {
		worker.addEventListener("statechange", () => {
			if (worker.state === "activated") resolve();
			if (worker.state === "redundant") reject(new Error("alerts: the service worker did not start"));
		});
	});
}

/** "Chrome · Android": product names, the same in every language. The first match counts, as browsers name others too. */
export function browserName(agent = navigator.userAgent): string {
	const browser = [
		[/\bEdg(e|A|iOS)?\//, "Edge"],
		[/\bOPR\//, "Opera"],
		[/\bSamsungBrowser\//, "Samsung Internet"],
		[/\b(Firefox|FxiOS)\//, "Firefox"],
		[/\b(CriOS|Chrome)\//, "Chrome"],
		[/\bSafari\//, "Safari"],
	] as const;
	const system = [
		[/\bAndroid\b/, "Android"],
		[/\biPhone\b/, "iPhone"],
		[/\biPad\b/, "iPad"],
		[/\bCrOS\b/, "ChromeOS"],
		[/\bMacintosh\b/, "Mac"],
		[/\bWindows\b/, "Windows"],
		[/\bLinux\b/, "Linux"],
	] as const;
	return [browser, system].flatMap((names) => names.find(([pattern]) => pattern.test(agent))?.[1] ?? []).join(" · ");
}

function bytesOf(text: string): Uint8Array<ArrayBuffer> {
	const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
	return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function base64url(bytes: ArrayBuffer): string {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");
}
