// The details on a real page of a real session: the card, the popover and the sheet, what they say and open.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BROWSER_SKIP, DESKTOP, type openPage, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { PROSE, STUB, sessionPage } from "./page.ts";

type Page = Awaited<ReturnType<typeof openPage>>["browser"];

const WIDE = { width: 1920, height: 1040, phone: false } as const;
const TOGGLE = "[data-details-toggle]";
const CARD = '[data-details="card"]';
const POPOVER = '[data-details="popover"]';
const SHEET = '[data-details="sheet"]';

const shows = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const gone = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;
const says = (selector: string, text: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(text)})`;

/** The sections drawn, in order. */
const SECTIONS = `[...document.querySelectorAll("[data-details-section]")]
	.filter((one) => one.checkVisibility()).map((one) => one.dataset.detailsSection)`;

/** Everything read: two subagents at work, the repository, the composer's figures. */
async function filled(b: Page, form: string): Promise<void> {
	await b.wait(`document.querySelectorAll('${form} [data-details-subagent]').length === 2`);
	await b.wait(says(`${form} [data-details-changes]`, "2 files"));
	await b.wait(shows(`${form} [data-figure-value]`));
	await b.wait(`document.querySelectorAll('${form} [data-details-elapsed]')[0].textContent !== ""`);
	// Two rows may still move as both runs report; and a tooltip or a popup fades in.
	await pause(500);
}

async function shots(b: Page, name: string): Promise<void> {
	for (const scheme of ["light", "dark"] as const) {
		await b.colorScheme(scheme);
		await pause(300);
		await b.screenshot(join(SHOTS, `${name}-${scheme}.png`));
	}
	await b.colorScheme("light");
}

/** Ctrl+I, as the keyboard sends it. */
async function shortcut(b: Page): Promise<void> {
	const key = { key: "i", code: "KeyI", windowsVirtualKeyCode: 73, modifiers: 2 };
	await b.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
	await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

it("a card beside the chat on a wide screen", { skip: BROWSER_SKIP }, async () => {
	const { browser: b, folder, close } = await sessionPage(WIDE, [STUB]);
	try {
		await b.wait(shows(CARD));
		await filled(b, CARD);
		await shots(b, "wide");
		assert.deepEqual(await b.evaluate(SECTIONS), [
			"location",
			"git",
			"subagents",
			"test.sections.early",
			"test.sections.late",
			"context",
		]);
		assert.equal(await b.evaluate(`document.querySelector("[data-stub-early]").dataset.stubEarly`), "opens");
		assert.equal(await b.text(`${CARD} [data-details-branch]`), "launch-frost");
		assert.match(await b.text(`${CARD} [data-details-section="git"]`), /↑2.*↓1.*\+3.*−1/s);
		assert.equal(await b.evaluate(`document.querySelector("[data-details-folder]").title`), folder);

		// Clear of the chat's text and the composer, inside the window.
		const card = await b.box(CARD);
		for (const other of ["[data-main-foot]", "[data-composer]"]) {
			const box = await b.box(other);
			assert.ok(box.x + box.width < card.x, `${other} ends at ${box.x + box.width}, the card starts at ${card.x}`);
		}
		assert.ok(card.x + card.width <= WIDE.width);

		// The earlier and the archived one, folded until asked for.
		await b.click("[data-details-previous]");
		await b.wait(says('[data-details-subagent="flight-timeline"]', "flight-timeline"));
		await b.wait(says('[data-details-subagent="old-plan"]', "Archived"));
		await pause(300);
		await b.screenshot(join(SHOTS, "wide-previous.png"));

		// Read again as a run of the session ends.
		await writeFile(join(folder, "more.txt"), "1\n2\n3\n");
		await b.type("[data-composer-field]", "And the dome.");
		await b.enter();
		await b.wait(says("[data-details-changes]", "3 files"));

		// Read again as the person comes back, once some seconds passed.
		await pause(5_000);
		execFileSync("git", ["clean", "-fd"], { cwd: folder });
		await b.evaluate(`window.dispatchEvent(new Event("focus"))`);
		await b.wait(says("[data-details-changes]", "1 file"));

		// The shortcut from the composer; what it leaves is remembered.
		await b.click("[data-composer-field]");
		await shortcut(b);
		await b.wait(gone(CARD));
		await b.evaluate("location.reload()");
		await b.wait(shows(TOGGLE));
		await b.wait(shows("[data-composer-field]"));
		await pause(500);
		assert.equal(await b.evaluate(gone(CARD)), true, "stays closed after a reload");
		await b.click(TOGGLE);
		await b.wait(shows(CARD));
	} finally {
		await close();
	}
});

it("opens the changes and subagents, and gives way to them", { skip: BROWSER_SKIP }, async () => {
	const { browser: b, close } = await sessionPage(WIDE, []);
	try {
		await b.wait(shows(CARD));
		await filled(b, CARD);
		assert.deepEqual(await b.evaluate(SECTIONS), ["location", "git", "subagents", "context"]);
		await b.click("[data-details-changes]");
		await b.wait(shows('[data-pane="part:pi.vcs.changes"], [data-coding-view*="pi.vcs.changes"]'));
		await b.wait(gone(CARD));
		await pause(800);
		await b.screenshot(join(SHOTS, "wide-changes-open.png"));
		await b.click(TOGGLE);
		await b.wait(shows(POPOVER));
		await b.click(`${POPOVER} [data-details-subagent="launch-tower"]`);
		await b.wait(shows("[data-subagents-pane]"));
		await b.wait(gone(POPOVER));
		// Closed again, the chat's room is back and the card with it.
		while (await b.evaluate(shows("[data-pane-close]"))) {
			await b.evaluate(`document.querySelector("[data-pane-close]").click()`);
			await pause(300);
		}
		await b.wait(shows(CARD));
		// The same details as a tab of the session, from the area's "+".
		await b.click("[data-pane-group-end] button");
		await b.wait(`[...document.querySelectorAll('[role="menuitem"]')].some((one) => one.textContent === "Details")`);
		await b.evaluate(
			`[...document.querySelectorAll('[role="menuitem"]')].find((one) => one.textContent === "Details").click()`,
		);
		await filled(b, '[data-details="view"]');
		await b.screenshot(join(SHOTS, "wide-as-tab.png"));
	} finally {
		await close();
	}
});

it("a popover where there is no room", { skip: BROWSER_SKIP }, async () => {
	const { browser: b, close } = await sessionPage(DESKTOP, [STUB]);
	try {
		await b.wait(shows(TOGGLE));
		await pause(1_000);
		assert.equal(await b.evaluate(gone("[data-details]")), true, "closed until asked for");
		await b.click(TOGGLE);
		await filled(b, POPOVER);
		await shots(b, "desktop");
		await b.escape();
		await b.wait(gone(POPOVER));
		await b.click("[data-composer-field]");
		await shortcut(b);
		await b.wait(shows(POPOVER));
	} finally {
		await close();
	}
});

it("a sheet on a phone", { skip: BROWSER_SKIP }, async () => {
	const { browser: b, close } = await sessionPage(PHONE, [STUB]);
	try {
		await b.wait(shows(TOGGLE));
		await b.wait(shows("[data-composer-field]"));
		await b.click(TOGGLE);
		await filled(b, SHEET);
		await shots(b, "phone");
		await b.click("[data-details-changes]");
		await b.wait(gone(SHEET));
		await b.wait(shows('[data-coding-view*="pi.vcs.changes"]'));
		await pause(500);
		await b.screenshot(join(SHOTS, "phone-changes-open.png"));
		// Over the changes already: the same press only closes the sheet.
		await b.click(TOGGLE);
		await b.click(`${SHEET} [data-details-changes]`);
		await b.wait(gone(SHEET));
		await b.click(TOGGLE);
		await b.wait(shows(SHEET));
		await b.back();
		await b.wait(gone(SHEET));
	} finally {
		await close();
	}
});

/** Where the chat's parts stand: the transcript's column (inside its padding), the dock, the scroller, the pane. */
const PLACES = `(() => {
	const chat = document.querySelector('[data-pane-body][data-pane="transcript"]');
	const box = (one) => { const { left, right, top } = one.getBoundingClientRect(); return { left, right, top }; };
	const column = chat.querySelector("[data-transcript] [data-selectable]");
	const padding = parseFloat(getComputedStyle(column).paddingLeft);
	const { left, right } = box(column);
	return {
		text: { left: left + padding, right: right - padding },
		dock: box(chat.querySelector("[data-main-foot]")),
		composer: box(chat.querySelector("[data-composer-field]")),
		toEnd: box(chat.querySelector("[data-transcript-to-end]")),
		scroller: box(column.parentElement),
		pane: box(chat),
		scroll: column.parentElement.scrollTop,
		height: column.parentElement.scrollHeight,
	};
})()`;

type Side = { readonly left: number; readonly right: number; readonly top: number };
type Places = Readonly<Record<"text" | "dock" | "composer" | "toEnd" | "scroller" | "pane", Side>> & {
	readonly scroll: number;
	readonly height: number;
};

const middle = ({ left, right }: Side) => (left + right) / 2;

function near(a: number, b: number, what: string): void {
	assert.ok(Math.abs(a - b) <= 1, `${what}: ${a} and ${b}`);
}

/** The transcript, the composer and the button to the end stand on one middle; the scrollbar at the pane's edge. */
function aligned(at: Places): void {
	near(at.text.left, at.dock.left, "the text's and the composer's start");
	near(at.text.right, at.dock.right, "the text's and the composer's end");
	near(middle(at.toEnd), middle(at.text), "the button to the end");
	near(at.scroller.right, at.pane.right, "the scrollbar's edge");
}

/** His window, not maximized. */
const RESTORED = { width: 1561, height: 989, phone: false } as const;

it("the chat moves aside where only both margins together have room", { skip: BROWSER_SKIP }, async () => {
	const prose = Array.from({ length: 24 }, (_, at) => `Point ${at + 1}: ${PROSE}`).join("\n\n");
	const { browser: b, close } = await sessionPage(RESTORED, [STUB], prose);
	const places = () => b.evaluate<Places>(PLACES);
	try {
		await b.wait(shows(CARD));
		await filled(b, CARD);
		await b.wait(`document.body.innerText.includes("Point 24:")`);
		await b.evaluate(`document.querySelector("[data-transcript] [data-selectable]").parentElement.scrollBy(0, -400)`);
		await pause(500);
		const open = await places();
		const card = await b.box(CARD);
		aligned(open);
		assert.ok(
			open.composer.right + 8 <= card.x,
			`the composer ends at ${open.composer.right}, the card starts at ${card.x}`,
		);
		assert.ok(middle(open.text) < middle(open.pane) - 50, "moved toward the start");
		assert.ok(open.composer.left >= open.pane.left, "still whole in its pane");
		await shots(b, "restored");

		// What reaches past the pane's edge is no target: beside it is the sidebar, inside it the chat's scroller.
		const under = (x: number) =>
			b.evaluate<boolean>(
				`document.querySelector('[data-pane="transcript"]').contains(document.elementFromPoint(${x}, 500))`,
			);
		assert.equal(await under(open.pane.left - 40), false);
		assert.equal(await under(open.pane.left + 20), true);

		await b.click(TOGGLE);
		await b.wait(gone(CARD));
		await pause(300);
		const closed = await places();
		aligned(closed);
		near(middle(closed.text), middle(closed.pane), "centred again");
		assert.equal(closed.scroll, open.scroll, "the reader stays where they were");
		assert.equal(closed.height, open.height, "no line wrapped anew");
		await b.screenshot(join(SHOTS, "restored-closed.png"));
		await b.click(TOGGLE);
		await b.wait(shows(CARD));
		await pause(300);
		const again = await places();
		near(again.text.left, open.text.left, "moved as before");
		assert.equal(again.scroll, open.scroll);

		// An answer coming in measures nothing: the pane's box is read for the card's place alone.
		await b.evaluate(`(() => {
			const pane = document.querySelector('[data-pane="transcript"]');
			window.measured = 0;
			pane.getBoundingClientRect = function () { window.measured++; return Element.prototype.getBoundingClientRect.call(this); };
		})()`);
		await b.type("[data-composer-field]", "Once more.");
		await b.enter();
		await b.wait(`(document.body.innerText.match(/Point 24:/g) ?? []).length === 2`);
		await pause(500);
		assert.equal(await b.evaluate("window.measured"), 0);

		// Maximized, the end margin alone has room: nothing moves. Below the limit: the popover, the chat centred.
		await b.size(WIDE);
		await pause(500);
		const wide = await places();
		aligned(wide);
		near(middle(wide.text), middle(wide.pane), "centred on a wide window");
		assert.equal(await b.evaluate(shows(CARD)), true);
		await b.size({ width: 1440, height: 900, phone: false });
		await b.wait(gone(CARD));
		const narrow = await places();
		aligned(narrow);
		near(middle(narrow.text), middle(narrow.pane), "centred below the limit");
		await b.click(TOGGLE);
		await b.wait(shows(POPOVER));
		await b.screenshot(join(SHOTS, "below-limit.png"));
	} finally {
		await close();
	}
});

it("only the chat's own pane moves", { skip: BROWSER_SKIP }, async () => {
	const { browser: b, close } = await sessionPage({ width: 2400, height: 1040, phone: false }, []);
	try {
		await b.wait(shows(CARD));
		await filled(b, CARD);
		await b.click('[data-details-subagent="launch-tower"]');
		await b.wait(shows("[data-subagents-pane] [data-main-foot]"));
		await pause(800);
		assert.equal(await b.evaluate(shows(CARD)), true, "the chat's pane still has the room, moved aside");
		const chat = await b.evaluate<Places>(PLACES);
		aligned(chat);
		assert.ok(middle(chat.text) < middle(chat.pane) - 20, "the chat moved");
		const other = await b.evaluate<{ readonly dock: Side; readonly pane: Side }>(`(() => {
			const view = document.querySelector("[data-subagents-pane]");
			const box = (one) => { const { left, right, top } = one.getBoundingClientRect(); return { left, right, top }; };
			return { dock: box(view.querySelector("[data-main-foot]")), pane: box(view) };
		})()`);
		near(middle(other.dock), middle(other.pane), "the subagent's view stays centred");
		await b.screenshot(join(SHOTS, "beside-subagent.png"));
	} finally {
		await close();
	}
});

it("the stub's copy of the contract is the published one", async () => {
	const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
	assert.equal(await read("./sections-stub/details-contract.ts"), await read("../plugin/contract.web.ts"));
});
