// Where a person finds the pages: once each in the coding app's sidebar, also with its things switched off.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import * as w from "./world.ts";

const { context } = w;
const USAGE = fileURLToPath(new URL("../../usage/plugin/web.tsx", import.meta.url));
// Usage as a page of the coding app, once it is one.
const usageToo = existsSync(USAGE) && readFileSync(USAGE, "utf8").includes("thingPage(");
const PAGES = [
	["Schedules", `document.querySelector("[data-schedules-screen]") !== null`],
	...(usageToo ? [["Usage", `document.body.innerText.includes("Read plan limits")`]] : []),
] as unknown as readonly (readonly [string, string])[];

const links = (name: string) =>
	`[...document.querySelectorAll("a")].filter((one) => one.textContent.trim() === "${name}" && one.checkVisibility())`;
/** The rail's row or link of the page shown is marked: its row by the rail, the link by itself. */
const marked = (name: string) =>
	`${links(name)}.some((one) => one.matches('[aria-current="page"], [data-active]') || one.closest("[data-active]") !== null || one.querySelector("[data-active]") !== null)`;

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["phone", PHONE, "dark"],
] as const)
	it(`the sidebar leads to the pages (${name})`, { skip: BROWSER_SKIP }, async () => {
		const usage = usageToo ? await w.besideAs("usage") : undefined;
		w.setClock(Date.now());
		const plugins = [...w.PLUGINS, ...(usage === undefined ? [] : [usage.path])];
		const page = await openPage({ plugins, as: owner, viewport, colorScheme }, context);
		const { browser: b } = page;
		const DRAWER = `document.querySelector("[data-coding-drawer]") !== null`;
		const openRail = async () => {
			if (!viewport.phone) return;
			const menu = `[...document.querySelectorAll("button")].find((one) => one.getAttribute("aria-label") === "Projects and sessions")`;
			await b.wait(`${menu} !== undefined && !(${DRAWER})`);
			await b.evaluate(`${menu}.click()`);
			await b.wait(DRAWER);
		};
		const things = async (state: string) => {
			const button = `document.querySelector("[data-coding-things-switch]")`;
			await b.wait(`${button} !== null`);
			while ((await b.evaluate(`${button}.dataset.codingThingsSwitch`)) !== state) {
				const before = await b.evaluate(`${button}.dataset.codingThingsSwitch`);
				await b.evaluate(`${button}.click()`);
				await b.wait(`${button}.dataset.codingThingsSwitch !== ${JSON.stringify(before)}`);
			}
		};
		try {
			await page.open("/?app=pi.coding.app");
			for (const state of ["content", "all", "none"]) {
				await openRail();
				await things(state);
				for (const [title] of PAGES) await b.wait(`${links(title)}.length === 1`);
				await new Promise((resolve) => setTimeout(resolve, 600));
				await b.screenshot(join(SHOTS, `rail-${name}-${state}.png`));
				for (const [index, [title, shown]] of PAGES.entries()) {
					if (index > 0) await openRail();
					await b.evaluate(`${links(title)}[0].click()`);
					await b.wait(shown);
					if (viewport.phone) await b.wait(`!(${DRAWER})`);
					await openRail();
					await b.wait(`${links(title)}.length === 1 && ${marked(title)}`);
					await b.screenshot(join(SHOTS, `rail-${name}-${state}-${title.toLowerCase()}.png`));
					// Pressed again while its page shows: a phone's drawer closes all the same.
					await b.evaluate(`${links(title)}[0].click()`);
					if (viewport.phone) await b.wait(`!(${DRAWER})`);
				}
			}
			// An address kept from before the page moved into the coding app.
			await page.open("/?app=local.schedules.app");
			await b.wait(`document.body.innerText.trim().length > 20`);
			await b.screenshot(join(SHOTS, `old-address-${name}.png`));
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
			await usage?.remove();
		}
	});
