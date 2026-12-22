// The setting as the owner sees and changes it.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName, until } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, SHOTS, within } from "@earendil-works/pi-roam/v1/testing";
import { CompactionSettings } from "../plugin/contract.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["phone", PHONE, "dark"],
] as const)
	it(`shows and changes the size (${name})`, { skip: BROWSER_SKIP }, async () => {
		const page = await openPage({ plugins: [ROOT], as: owner, viewport, colorScheme }, context);
		try {
			const { browser: b, server: t } = page;
			const { thing, pi } = await t.host.root(async (ctx) => {
				const one = await ctx.get(OneThing, { kind: CompactionSettings.name as KindName });
				return {
					thing: await until(one.thing, (id) => id !== "", within("the setting", ctx)),
					pi: await (await ctx.get(Things, {})).pi({}, ctx),
				};
			}, context);
			await page.open(`/w/${pi}/t/${thing}/settings`);
			await b.wait(`document.body.innerText.includes("400,000 tokens")`);
			await b.screenshot(join(SHOTS, `compaction-${name}.png`));
			const row = `[...document.querySelectorAll("button")].find((one) => one.textContent.includes("400,000 tokens"))`;
			await b.evaluate(`${row}.focus()`);
			await b.enter();
			const option = `[...document.querySelectorAll('[role^="menuitem"], [role="option"], [role="radio"]')].find((one) => one.textContent.includes("300,000 tokens"))`;
			await b.wait(`${option} !== undefined`);
			await b.evaluate(`${option}.click()`);
			await b.wait(`document.querySelector('[data-compaction-after="300000"]') !== null`);
			assert.deepEqual(t.errors, []);
		} finally {
			await page.close(context);
		}
	});
