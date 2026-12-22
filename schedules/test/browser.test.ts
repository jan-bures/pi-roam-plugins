// The page as a person uses it: make a schedule, run it, open its session; a webhook's address shown once.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import * as w from "./world.ts";

const { context } = w;

const RAIL = `document.querySelector("[data-coding-rail]")?.checkVisibility() === true`;
const WIDE = { width: 1920, height: 1000, phone: false } as const;

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["desktop-dark", DESKTOP, "dark"],
	["phone", PHONE, "dark"],
	["phone-light", PHONE, "light"],
] as const) {
	it(`makes, runs, edits and deletes schedules (${name})`, { skip: BROWSER_SKIP }, async () => {
		w.setClock(Date.now());
		const folder = await w.folder();
		const page = await openPage(
			{ plugins: w.PLUGINS, as: owner, viewport, colorScheme, allowWarnings: "the test model" },
			context,
		);
		const { browser: b, server: t } = page;
		const shot = (what: string) => b.screenshot(join(SHOTS, `${name}-${what}.png`));
		const press = async (text: string) => {
			const found = `[...document.querySelectorAll("button, a, [role=option], [role=menuitem], [role=menuitemradio]")]
				.filter((one) => one.checkVisibility() && one.textContent.trim().startsWith(${JSON.stringify(text)})).at(-1)`;
			await b.wait(`${found} !== undefined`);
			await b.evaluate(`${found}.click()`);
		};
		const says = (text: string) => b.wait(`document.body.innerText.includes(${JSON.stringify(text)})`);
		try {
			await w.project(t, page.as, folder, ["CI is green."]);
			await page.open(await w.pagePath(t));
			await says("No schedules yet");
			if (!viewport.phone) assert.equal(await b.evaluate(RAIL), true, "the sidebar stays");
			await shot("empty");
			await press("New schedule");
			await b.wait(`document.querySelector("[data-schedule-form]") !== null`);
			await b.type('[data-schedule-form] input[placeholder="Check CI"]', "Check CI");
			await b.type("[data-schedule-form] textarea", "Say what failed in CI since yesterday.");
			await b.evaluate(
				`document.querySelector("[data-schedule-target] button, button[data-schedule-target]").click()`,
			);
			await says("Choose a place");
			await shot("place");
			await press("Shop");
			await says("First run:");
			await shot("form");
			await press("Make schedule");
			await says("Every weekday at 09:00");
			await press("Run now");
			await b.wait(`document.querySelector('[data-schedule-run="running"]') !== null`);
			w.setClock(w.now() + 60_000);
			await b.wait(`document.querySelector('[data-schedule-run="done"]') !== null`);
			await w.save(t, page.as, {
				...(await draft()),
				name: "Tidy the notes",
				when: { kind: "every", minutes: 120 },
			});
			await w.save(t, page.as, {
				...(await draft()),
				name: "Release",
				zone: "America/New_York",
				when: { kind: "cron", expression: "0 9 1 * *" },
			});
			await says("Cron 0 9 1 * *");

			await press("New schedule");
			await b.type('[data-schedule-form] input[placeholder="Check CI"]', "On a push");
			await b.type("[data-schedule-form] textarea", "Read the event and sum it up.");
			await b.evaluate(`document.querySelector("[data-schedule-when] button, button[data-schedule-when]").click()`);
			await press("When a webhook arrives");
			await says("Check signatures");
			await b.evaluate(
				`document.querySelector("[data-schedule-target] button, button[data-schedule-target]").click()`,
			);
			await says("Choose a place");
			await press("Shop");
			await shot("webhook-form");
			await press("Make schedule");
			await b.wait(`document.querySelector("[data-schedule-hook]") !== null`);
			await says("/x/local.schedules/hook/");
			await shot("webhook-address");
			await press("Close");
			await says("Waits for a webhook");
			assert.equal(await b.evaluate(`document.body.innerText.includes("/x/local.schedules/hook/")`), false);
			await shot("list");

			await b.evaluate(`document.querySelector('[aria-label="Edit Check CI"]').click()`);
			await says("Edit Check CI");
			assert.equal(
				await b.evaluate(`document.querySelector("[data-schedule-form] textarea").value`),
				"Say what failed in CI since yesterday.",
			);
			await b.back();
			await b.evaluate(`document.querySelector('[role=switch][aria-label="Check CI is on"]').click()`);
			await says("Paused");
			await b.evaluate(`document.querySelector('[aria-label="Delete Release"]').click()`);
			await says("It won't run again.");
			await shot("delete");
			await press("Delete");
			await b.wait(`document.querySelector('[data-schedule="Release"]') === null`);
			await b.evaluate(`document.querySelector('[data-schedule="Check CI"] a[href*="/w/"]').click()`);
			await says("CI is green.");
			await shot("session");
		} finally {
			await page.close(context);
			await w.removed(folder);
		}

		async function draft() {
			const [made] = await w.list(t, page.as);
			const { name, prompt, when, zone, target } = made!;
			return { name, prompt: prompt!, when, zone, target };
		}
	});
}

for (const [name, viewport, colorScheme] of [
	["beside", WIDE, "light"],
	["beside-narrow", DESKTOP, "dark"],
	["beside-phone", PHONE, "light"],
] as const) {
	it(`opens beside a chat (${name})`, { skip: BROWSER_SKIP }, async () => {
		w.setClock(Date.now());
		const folder = await w.folder();
		const details = await w.besideAs("details");
		const page = await openPage(
			{
				plugins: [...w.PLUGINS, details.path],
				as: owner,
				viewport,
				colorScheme,
				allowWarnings: "the test model",
			},
			context,
		);
		const { browser: b, server: t } = page;
		const says = (text: string) => b.wait(`document.body.innerText.includes(${JSON.stringify(text)})`);
		const shot = (what: string) => b.screenshot(join(SHOTS, `${name}-${what}.png`));
		const click = async (found: string) => {
			await b.wait(`${found} != null`);
			await b.evaluate(`${found}.click()`);
		};
		try {
			const { pi, place } = await w.project(t, page.as, folder, ["Noted."]);
			const session = await w.session(t, page.as, place, "Errands");
			const other = await w.session(t, page.as, place, "Other");
			const at = Date.now() + 86_400_000;
			const draft = {
				prompt: "Look at it.",
				when: { kind: "once", at: at as never },
				zone: "Europe/Prague",
			} as const;
			await w.save(t, page.as, { ...draft, name: "Look at the deploy", target: { kind: "session", session } });
			await w.save(t, page.as, { ...draft, name: "Elsewhere", target: { kind: "session", session: other } });
			await page.open(`/w/${pi}/${place}/${session}`);
			await b.wait(`document.querySelector("[data-composer-field]") !== null`);
			await b.wait(`document.querySelector("[data-details-toggle], [data-schedules-details]") !== null`);
			if (!(await b.evaluate(`document.querySelector("[data-schedules-details]") !== null`)))
				await click(`document.querySelector("[data-details-toggle]")`);
			await says("Look at the deploy");
			assert.match(await b.text("[data-schedules-details]"), /^Look at the deploytomorrow \d\d:\d\d$/);
			await shot("details");
			await click(`document.querySelector("[data-schedules-details] button")`);
			await says("Edit Look at the deploy");
			assert.equal(
				await b.evaluate(`location.pathname.includes(${JSON.stringify(session)})`),
				true,
				"still in the session",
			);
			await shot("edit");
			await click(
				`[...document.querySelectorAll("[data-schedules-screen] button")].find((one) => one.textContent === "All schedules")`,
			);
			await says("In this session");
			await shot("list");
			await click(`document.querySelector("[data-schedules-new]")`);
			await b.wait(
				`document.querySelector("[data-schedules-screen=new] [data-schedule-target]")?.textContent.includes("This session")`,
			);
			await shot("new");
			const over = `(() => { const one = document.querySelector("[data-schedules-screen]"); return one.scrollWidth - one.clientWidth; })()`;
			assert.ok((await b.evaluate<number>(over)) <= 0, "nothing is cut or scrolls sideways");
			await b.back();
			// A phone shows one view of a session at a time: Back goes from any of them to the chat.
			if (viewport.phone)
				await b.wait(`document.querySelector("[data-composer-field]")?.checkVisibility() === true`);
			else await says("In this session");
			assert.deepEqual(t.errors, []);
		} finally {
			await page.close(context);
			await details.remove();
			await w.removed(folder);
		}
	});
}
