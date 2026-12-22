import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import * as w from "../../schedules/test/world.ts";
import { Store } from "../plugin/store.ts";

const { context } = w;
for (const [name, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	it(
		`inspects and removes a session subscription and makes a Global source (${name})`,
		{ skip: BROWSER_SKIP },
		async () => {
			const folder = await w.folder();
			const details = await w.besideAs("details");
			const page = await openPage(
				{
					plugins: [fileURLToPath(new URL("../plugin/", import.meta.url)), details.path, TEST_MODEL_PROVIDER],
					as: owner,
					viewport,
					colorScheme: "light",
					allowWarnings: "the test model",
				},
				context,
			);
			const { browser: b, server: t } = page;
			const says = (text: string) => b.wait(`document.body.innerText.includes(${JSON.stringify(text)})`);
			const press = async (text: string) => {
				const find = `[...document.querySelectorAll('button')].filter(e=>e.checkVisibility() && e.textContent.trim()===${JSON.stringify(text)}).at(-1)`;
				await b.wait(`${find}!==undefined`);
				await b.evaluate(`${find}.click()`);
			};
			const shot = async (tag: string) => {
				for (const scheme of ["light", "dark"] as const) {
					await b.colorScheme(scheme);
					await new Promise((resolve) => setTimeout(resolve, 300));
					await b.screenshot(join(SHOTS, `${name}-${tag}-${scheme}.png`));
				}
			};
			try {
				const { pi, place } = await w.project(t, page.as, folder, ["OK"]);
				const session = await w.session(t, page.as, place, "Builds");
				const other = await w.session(t, page.as, place, "Other");
				await t.host.root(async (ctx) => {
					const store = await ctx.get(Store, {});
					for (const [id, target] of [
						["build.complete", session],
						["other.event", other],
					] as const)
						await store.add(
							{
								id,
								session: target,
								server: ids.thing("builds"),
								name: id,
								label: "Builds",
								arguments: { branch: "main" },
								once: false,
								prompt: "Check the build.",
								status: "paused",
								note: "Sign in again",
								delivered: 1,
								lastAt: Date.now(),
								gap: true,
							},
							ctx,
						);
				}, context);
				await page.open(`/w/${pi}/${place}/${session}`);
				await b.wait(
					`document.querySelector('[data-details-toggle],[data-details-section="local.mcp-events.session"]')!==null`,
				);
				if (!(await b.evaluate(`document.body.innerText.includes('1 subscription')`)))
					await b.evaluate(`document.querySelector('[data-details-toggle]')?.click()`);
				await press("1 subscription");
				await says("build.complete");
				assert.equal(await b.evaluate(`document.body.innerText.includes('other.event')`), false);
				await shot("list");
				await press("Remove");
				await says("Remove build.complete?");
				await press("Remove");
				await says("No subscriptions yet");
				await press("Add source");
				const url = 'input[placeholder="https://example.com/mcp"]';
				await b.wait(`document.querySelector('${url}')!==null`);
				assert.equal(await b.evaluate(`!!document.querySelector('[data-mcp-events] ${url}')`), true);
				await press("Cancel");
				await press("Add source");
				await b.type(url, "https://example.com/mcp");
				await shot("make");
				await press("Make");
				await says("Sign in");
				await shot("settings");
				assert.deepEqual(t.errors, []);
			} finally {
				await page.close(context);
				await details.remove();
				await w.removed(folder);
			}
		},
	);
}
