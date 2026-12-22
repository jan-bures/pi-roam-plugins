// What the agents' tools do in the session's browser. Everything that changes a page goes through `agentActs`, so a
// person using it goes first; looking doesn't wait.

import { addressOf } from "./address-text.ts";
import type { BrowserHost } from "./host.ts";
import { TEXT_MAX } from "./limits.ts";
import type { Answer, Ask } from "./own.ts";
import type { SessionBrowser } from "./session-browser.ts";
import { pause, Refused, type Tab } from "./tab.ts";

export async function act(
	host: BrowserHost,
	session: string,
	ask: Ask,
	signal: AbortSignal | undefined,
): Promise<Answer> {
	if (ask.do === "open") {
		const url = ask.url === undefined ? undefined : webAddress(ask.url);
		const browser = await host.open(session);
		const tab = await browser.agentActs(async (free) => {
			if (ask.viewport !== undefined) await browser.resize(ask.viewport);
			// The first tab stands empty after a browser is opened with none.
			const opened = await browser.open();
			free();
			if (url !== undefined) await go(opened, url);
			return opened;
		});
		return answer(browser, tab);
	}
	const browser = host.find(session);
	if (browser === undefined) {
		if (ask.do === "close") return { tabs: [] };
		throw new Refused("no page is open in this session's browser; open one first");
	}
	browser.usedAt = Date.now();
	if (ask.do === "close") {
		if (ask.all === true) {
			await browser.agentActs(() => host.close(session));
			return { tabs: [] };
		}
		const closed = tabOf(browser, ask.tab);
		await browser.agentActs(async () => {
			await browser.close(closed);
			await pause(100);
		});
		return host.find(session) === browser && browser.active !== undefined ? { tabs: tabsOf(browser) } : { tabs: [] };
	}
	const tab = tabOf(browser, ask.tab);
	switch (ask.do) {
		case "snapshot": {
			await tab.settle();
			const { text, cut } = await tab.snapshot();
			return { ...answer(browser, tab), page: text, ...(cut ? { cut: true as const } : {}) };
		}
		case "screenshot": {
			await tab.settle();
			const clip = ask.ref === undefined ? undefined : browser.clip(await tab.boxOf(ask.ref));
			const data = await browser.picture(tab, clip);
			return { ...answer(browser, tab), image: { type: "image", data, mimeType: "image/jpeg" } };
		}
		case "console":
			return {
				...answer(browser, tab),
				...text(tab.log.map(({ kind, text }) => `[${kind}] ${text}`).join("\n"), "end"),
			};
		case "wait":
			return { ...(await waited(tab, ask, signal)), ...answer(browser, tab) };
	}
	let value: string | undefined;
	await browser.agentActs(async (free) => {
		browser.show(tab);
		switch (ask.do) {
			case "navigate":
				if ((ask.url === undefined) === (ask.go === undefined)) throw new Refused("give either url or go");
				if (ask.url !== undefined) return go(tab, webAddress(ask.url));
				if (ask.go === "reload") await tab.reload();
				else if (!(await tab.step(ask.go === "back" ? -1 : 1)))
					throw new Refused(`there is no page to go ${ask.go} to`);
				break;
			case "click":
				await tab.click(ask.ref, ask.double === true, free);
				break;
			case "type":
				await tab.type(ask.ref, ask.text, ask.append === true, free);
				if (ask.submit === true) {
					free();
					await tab.press("Enter");
				}
				break;
			case "press":
				await tab.press(ask.key);
				break;
			case "select":
				await tab.choose(ask.ref, ask.options);
				break;
			case "scroll":
				await tab.scroll(ask.dx ?? 0, ask.dy ?? (ask.dx === undefined ? 600 : 0), browser.size, ask.ref);
				break;
			case "evaluate":
				value = await tab.evaluate(ask.expression);
				break;
		}
		await tab.settle();
	});
	// A click may have opened a tab, which shows now.
	return { ...answer(browser, tab), ...(value === undefined ? {} : text(value, "start")) };
}

/** Opens `url` and waits for it for a while: a slow page goes on loading after the answer. */
async function go(tab: Tab, url: string): Promise<void> {
	await Promise.race([tab.go(url), pause(10_000)]);
	await tab.settle();
}

async function waited(
	tab: Tab,
	{ text, gone, url, timeout }: Extract<Ask, { readonly do: "wait" }>,
	signal: AbortSignal | undefined,
): Promise<{ met: boolean }> {
	const until = Date.now() + (timeout ?? 10) * 1_000;
	const met = async () => {
		if (tab.loading) return false;
		if (url !== undefined && !tab.url.includes(url)) return false;
		if (text !== undefined && !(await tab.shows(text).catch(() => false))) return false;
		return gone === undefined || !(await tab.shows(gone).catch(() => true));
	};
	for (;;) {
		signal?.throwIfAborted();
		if (await met()) return { met: true };
		if (Date.now() >= until) return { met: false };
		await pause(200);
	}
}

function webAddress(text: string): string {
	const url = addressOf(text);
	if (url === undefined) throw new Refused("only http and https addresses (and about:blank) open in this browser");
	return url;
}

function tabOf(browser: SessionBrowser, name: string | undefined): Tab {
	const tab = name === undefined ? browser.active : browser.tabs.get(name);
	if (tab === undefined)
		throw new Refused(`there is no tab ${name ?? ""}; open: ${[...browser.tabs.keys()].join(", ") || "none"}`);
	return tab;
}

function tabsOf(browser: SessionBrowser): Answer["tabs"] {
	return browser
		.state()
		.tabs.map((tab) => ({ ...tab, shown: tab.id === browser.active?.id }))
		.map(({ id, ...rest }) => ({ tab: id, ...rest }));
}

const PROBLEMS = {
	blocked: "blocked: this browser opens only http and https pages, and neither Pi's own address nor link-local ones",
	failed: "the page did not open; the console tool says why",
	crashed: "the page crashed; navigate or reload it",
} as const;

function answer(browser: SessionBrowser, tab: Tab): Answer {
	const problem = tab.crashed ? "crashed" : tab.problem;
	return {
		tab: tab.id,
		url: tab.url.slice(0, 2_000),
		title: tab.title.slice(0, 200),
		tabs: tabsOf(browser),
		...(problem === undefined ? {} : { problem: PROBLEMS[problem] }),
	};
}

function text(all: string, keep: "start" | "end"): Pick<Answer, "page" | "cut"> {
	if (all.length <= TEXT_MAX) return { page: all };
	return { page: keep === "start" ? all.slice(0, TEXT_MAX) : all.slice(-TEXT_MAX), cut: true };
}
