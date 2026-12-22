// The browser host for the plugin's life, and how its objects reach it: through a registry, empty while the plugin
// restarts.

import {
	ChordError,
	contribute,
	type FacetHost,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { ConfigFiles, configFile, defineConfigFile, Http, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { BrowserHost } from "./host.ts";
import { messages } from "./messages.ts";
import { browserPlugin } from "./plugin.ts";

export const RunningBrowser = browserPlugin.registry<BrowserHost | null, BrowserHost | null>("running", { version: 1 });

const REPORTER = browserPlugin.id("running-host");

/** `local.browser.json`: which browser to run, where the first one found is not the one wanted. */
const BrowserFile = defineConfigFile({
	name: "local.browser.json",
	format: "jsonc",
	schema: obj({ executable: opt(str({ min: 1, max: 4_096 })) }),
	display: { "/executable": "value" },
	reporters: [REPORTER],
});

export function serveRunning(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RunningBrowser, { compose: (table) => table[0]?.value ?? null });
	contribute(host, browserPlugin.id("config-file"), (self) => self.contribute(ConfigFiles, [BrowserFile]));
	contribute(host, REPORTER, (self) => {
		const runtime = self.registry(ServerRuntime);
		const http = self.registry(Http);
		const file = configFile(self, BrowserFile);
		let executable: string | undefined;
		self.on(self.follow(file.attach), ({ value: state }) => {
			const { admin, pi } = state.layers;
			// An unreadable file keeps what was read last.
			if (admin.kind !== "unreadable" && pi.kind !== "unreadable")
				executable =
					(admin.kind === "read" ? admin.value.executable : undefined) ??
					(pi.kind === "read" ? pi.value.executable : undefined);
			file.report({ generation: state.generation, reporter: REPORTER, entries: [] });
		});
		const published = self.writable<BrowserHost | null>(null);
		self.contribute(RunningBrowser, published);
		self.onLive(async (ctx) => {
			const { home, listening } = runtime.value;
			const browser = new BrowserHost({
				home,
				executable: () => executable,
				pi: () => ({
					port: listening()?.port,
					hosts: new Set([...http.value.hosts].map((name) => name.replace(/:\d+$/, "").toLowerCase())),
				}),
			});
			published.set(browser);
			try {
				await untilAborted(ctx);
			} finally {
				await browser.stop();
			}
		});
	});
}

export function runningOr(browser: BrowserHost | null): BrowserHost {
	if (browser !== null) return browser;
	throw new ChordError({
		code: "unavailable",
		message: "browser: restarting; try again",
		details: { message: messages.message("restarting") },
	});
}
