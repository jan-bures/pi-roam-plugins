// The pane in a real page beside a real session: the owner uses the page the agent opened, and picks from it.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { site } from "./site.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));
const PAGE = "canvas[data-browser-page]";

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["phone", PHONE, "dark"],
] as const) {
	it(`shares a page with the agent (${name})`, { skip: BROWSER_SKIP }, async () => {
		const shop = await site();
		const folder = ids.folder(await mkdtemp(join(tmpdir(), "pi-browser-page-")));
		const page = await openPage(
			{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme, allowWarnings: "the test model" },
			context,
		);
		try {
			const { server: t, browser: b } = page;
			const by = { kind: "person", person: page.as.person } as const;
			const { pi, home } = await t.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const pi = await things.pi({}, ctx);
				const made = await makeWorkspace(
					things,
					Project,
					{ workspace: pi, name: "Home", input: { folder }, by },
					ctx,
				);
				return { pi, home: made.workspace };
			}, context);
			const read = `const { page } = await tools.local__browser__tools__snapshot({}); return page;`;
			const provider = await testModelProvider(
				t,
				{
					workspace: home,
					by: page.as,
					script: [
						callAnswer("codemode", {
							code: `return await tools.local__browser__tools__open({ url: "localhost:${shop.port}" });`,
						}),
						"The shop is open.",
						callAnswer("codemode", { code: read }),
						"I see it.",
					],
				},
				context,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const workspace = await t.host.root(
				async (ctx) =>
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{ workspace: home, name: "Shop", input: { model }, by },
							ctx,
						)
					).workspace,
				context,
			);
			const session = sessionOf(workspace);
			await page.open(`/w/${pi}/${home}/${workspace}`);
			await b.wait(`document.querySelector("[data-message]") !== null`);
			await (await t.client(page.as, context)).root(async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
				const feed = await ctx.get(AgentConversation, { session, conversation: main });
				await withTicks(feed, "send")!.submit(
					{ parts: ["Open the shop."], whenBusy: "steer", requestId: uuidv7() },
					ctx,
				);
			}, context);
			await b.wait(`document.body.innerText.includes("The shop is open.")`);
			// On a desktop the pane opened by itself; on a phone the card's button leads to it.
			if (name === "phone") {
				await b.screenshot(join(SHOTS, "browser-phone-card.png"));
				if (!(await b.evaluate(`document.querySelector("${PAGE}") !== null`))) await b.click("[data-browser-open]");
			}
			await b.wait(`document.querySelector("${PAGE}")?.offsetWidth > 0`);
			await b.wait(`${PIXEL}(0.5, 0.02)[3] === 255`);
			await b.screenshot(join(SHOTS, `browser-${name}-open.png`));

			// The order button of the page, pressed through its picture.
			await waitFor(() => shop.shown().at.order !== undefined);
			const spot = (what: string) => shop.shown().at[what]!;
			await press(b, spot("order"), name === "phone");
			await b.wait(`document.querySelector("[data-browser-said]").textContent.includes("You're using")`);
			await waitFor(() => shop.shown().said === "Ordered Ada, s");

			// Typed into the page.
			await press(b, spot("name"), name === "phone");
			if (name === "phone") await b.evaluate(`document.querySelector("[data-browser-sink]").focus()`);
			await b.call("Input.dispatchKeyEvent", {
				type: "keyDown",
				key: "End",
				code: "End",
				windowsVirtualKeyCode: 35,
			});
			await b.call("Input.insertText", { text: " L" });
			await waitFor(() => shop.shown().name === "Ada L");

			// The page's drop-down, drawn by the pane.
			await press(b, spot("size"), name === "phone");
			await b.wait(`document.querySelector("[data-browser-options]") !== null`);
			await b.screenshot(join(SHOTS, `browser-${name}-options.png`));
			await b.evaluate(`document.querySelectorAll("[data-browser-options] button")[1].click()`);
			await waitFor(() => shop.shown().size === "l");

			// A wrong address says so.
			await b.type("[data-browser-address]", `http://localhost:${t.port}/`);
			await b.enter();
			await b.wait(`document.body.innerText.includes("doesn't open Pi's own address")`);
			await b.screenshot(join(SHOTS, `browser-${name}-refused.png`));

			if (name === "desktop") {
				await b.click("[data-browser-more]");
				await b.click("[data-browser-record]");
				await b.wait(`document.querySelector("[data-browser-stop]") !== null`);
				await b.evaluate(SPY);
			}

			// The page stands still from here on: what the pane drew before is what it must show after.
			await new Promise((resolve) => setTimeout(resolve, 700));
			await b.evaluate(REMEMBER);
			await b.evaluate(`document.querySelector('button[aria-label="Pick an element for the message"]').click()`);
			await press(b, spot("title"), name === "phone");
			await waitFor(
				async () =>
					(await b.text("[data-browser-said]")) !== "Press something in the page to add it to your message.",
			);
			await new Promise((resolve) => setTimeout(resolve, 1_500));
			await b.screenshot(join(SHOTS, `browser-${name}-after-pick.png`));
			assert.deepEqual(await b.evaluate(COMPARE), { drawn: [], now: true }, "the page itself, during and after");
			if (name === "desktop") {
				await b.click("[data-browser-stop]");
				await b.wait("window.saved !== undefined");
				const saved = await b.evaluate<{ name: string; size: number }>("window.saved");
				assert.match(saved.name, /^browser-.*\.(webm|mp4)$/);
				assert.ok(saved.size > 1_000, `a video of ${saved.size} bytes`);
			} else {
				// The composer isn't there while the pane shows: the pick waits for it.
				await b.back();
			}
			await b.wait(`document.querySelector("[data-composer-field]").textContent.includes("<h1> Coffee order")`);
			await b.screenshot(join(SHOTS, `browser-${name}-picked.png`));
			if (name === "desktop") {
				await b.click("[data-message]");
				await b.enter();
				await b.wait(`document.body.innerText.includes("I see it.")`);
				await b.screenshot(join(SHOTS, `browser-${name}-sent.png`));
				// What the agent got of the pick, as its session keeps it: the words, and a JPEG.
				assert.ok(await kept(t.dataDir, "A person picked this element"));
				assert.ok(await kept(t.dataDir, "/9j/"));
			}
			assert.deepEqual(
				b.errors.filter((line) => !line.includes("test model")),
				[],
			);
		} finally {
			await page.close(context);
			await shop.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
}

/** Keeps the page as drawn now, and watches each later picture for one that is much unlike it. */
const REMEMBER = `(() => {
	const canvas = document.querySelector("${PAGE}");
	const small = () => { const c = document.createElement("canvas"); c.width = 64; c.height = 40; const x = c.getContext("2d");
		x.drawImage(canvas, 0, 0, 64, 40); return [...x.getImageData(0, 0, 64, 40).data]; };
	const first = small(), size = canvas.width + "x" + canvas.height;
	const far = () => { const now = small(); return now.reduce((sum, v, i) => sum + Math.abs(v - first[i]), 0) / now.length; };
	window.unlike = [];
	window.same = () => canvas.width + "x" + canvas.height === size && far() < 2;
	const draw = CanvasRenderingContext2D.prototype.drawImage;
	CanvasRenderingContext2D.prototype.drawImage = function (...args) {
		draw.apply(this, args);
		if (this.canvas === canvas && !window.same()) window.unlike.push([canvas.width, canvas.height, far()]);
	};
})()`;
const COMPARE = `({ drawn: window.unlike, now: window.same() })`;

const PIXEL = `((x, y) => { const c = document.querySelector("${PAGE}"); return c.getContext("2d").getImageData(c.width * x, c.height * y, 1, 1).data; })`;

/** Keeps what the pane would download. */
const SPY = `(() => { const make = URL.createObjectURL; URL.createObjectURL = (blob) => { window.blob = blob; return make.call(URL, blob); };
HTMLAnchorElement.prototype.click = function () { window.saved = { name: this.download, size: window.blob.size }; }; })()`;

async function kept(root: string, text: string): Promise<boolean> {
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true }))
		if (entry.isFile() && (await readFile(join(entry.parentPath, entry.name))).includes(text)) return true;
	return false;
}

type Driver = Awaited<ReturnType<typeof openPage>>["browser"];

/** Presses the live view at a share of the page, by mouse or finger. */
async function press(b: Driver, at: { readonly x: number; readonly y: number }, touch: boolean): Promise<void> {
	const box = await b.box(PAGE);
	const point = { x: box.x + box.width * at.x, y: box.y + box.height * at.y };
	if (touch) {
		await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
		await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		return;
	}
	for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
		await b.call("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons: 1, clickCount: 1 });
}

async function waitFor(done: () => boolean | Promise<boolean>): Promise<void> {
	for (let left = 200; left > 0; left--) {
		if (await done()) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.fail("it did not happen in twenty seconds");
}
