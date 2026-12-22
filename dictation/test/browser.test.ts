// The microphone in a real page: Chromium's own fake device plays a real voice, the real engine writes it down.
import assert from "node:assert/strict";
import { chmod, cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Context, BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DictationSettings } from "../plugin/contract.ts";
import { joined, MODEL_FOLDER, MODEL_SKIP, samplesOf, silence, wavFile, wavOf } from "./sound.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));

// The driver takes no flags of ours, only a Chromium: this one is a wrapper that adds the fake microphone.
const folder = await mkdtemp(join(tmpdir(), "dictation-page-"));
const chromium = join(folder, "chromium");
if (process.env.CHROMIUM_BIN !== undefined) {
	await writeFile(join(folder, "voice.wav"), wavFile(joined(silence(0.5), samplesOf(wavOf("en")))));
	const flags = `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture="${folder}/voice.wav%noloop"`;
	await writeFile(chromium, `#!/bin/sh\nexec "${process.env.CHROMIUM_BIN}" ${flags} "$@"\n`);
	await chmod(chromium, 0o755);
	process.env.CHROMIUM_BIN = chromium;
}
const { BROWSER_SKIP, DESKTOP, ids, openPage, owner, PHONE, SHOTS, TEST_MODEL_PROVIDER, testModelProvider, within } =
	await import("@earendil-works/pi-roam/v1/testing");
type Opened = Awaited<ReturnType<typeof openPage>>;

const skip = BROWSER_SKIP || MODEL_SKIP;
/** The plugin with a limit of 3 seconds, for the recording that runs into it. */
const SHORT = join(folder, "short");

before(async () => {
	await cp(ROOT, SHORT, { recursive: true, filter: (from) => !from.includes("node_modules") });
	await symlink(join(ROOT, "node_modules"), join(SHORT, "node_modules"));
	const limits = await readFile(join(SHORT, "limits.ts"), "utf8");
	await writeFile(join(SHORT, "limits.ts"), limits.replace("5 * 60", "3"));
});
after(() => rm(folder, { recursive: true, force: true }));

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["phone", PHONE, "dark"],
] as const) {
	it(`dictates into the draft of a session (${name})`, { skip }, async () => {
		await opened(ROOT, viewport, colorScheme, async (page, { session, settings }) => {
			const b = page.browser;
			await allowed(b, "granted");

			// No model yet: said at once, not after a minute of speaking.
			await page.open(session);
			await press(b, "start");
			await b.wait(`${PROBLEM}?.innerText.includes("There is no speech model")`);
			await b.settled("[data-dictation-problem]");
			await b.screenshot(join(SHOTS, `${name}-no-model.png`));

			// The owner names its folder in Settings.
			await page.open(settings);
			await b.wait(`document.querySelector('[data-dictation-model="missing"]') !== null`);
			await b.screenshot(join(SHOTS, `${name}-settings-missing.png`));
			await b.type("[data-dictation-folder]", MODEL_FOLDER);
			await b.enter();
			await b.wait(`document.querySelector('[data-dictation-model="found"]') !== null`);
			await b.screenshot(join(SHOTS, `${name}-settings-found.png`));

			await page.open(session);
			await b.type("[data-message]", "Before after");
			for (let each = 0; each < 6; each++) await arrowLeft(b);
			await press(b, "start");
			await state(b, "recording");
			await b.wait(`document.querySelector("[data-dictation-time]").textContent === "0:03"`);
			assert.ok(await b.evaluate(LOUD), "the meter moves");
			await b.screenshot(join(SHOTS, `${name}-recording.png`));
			await b.wait(`document.querySelector("[data-dictation-time]").textContent === "0:05"`);
			await press(b, "stop");
			await state(b, "transcribing");
			await b.screenshot(join(SHOTS, `${name}-transcribing.png`));
			await state(b, "idle");
			assert.match(
				await b.text("[data-message]"),
				/^Before ask not what your country can do for you.*ask what you can do for your country\. ?after$/i,
				"at the caret, between the words there",
			);
			await b.screenshot(join(SHOTS, `${name}-done.png`));
			assert.equal(await b.evaluate(`document.querySelector("[data-composer-send]").disabled`), false, "not sent");
			assert.deepEqual(b.errors, []);
		});
	});
}

it("works before a session exists, by its keys, and Escape discards", { skip }, async () => {
	await opened(ROOT, DESKTOP, "light", async (page, { start, chooseModel }) => {
		const b = page.browser;
		await chooseModel();
		await allowed(b, "granted");
		await page.open(start);
		await b.click("[data-message]");
		await shortcut(b);
		await state(b, "recording");
		await b.wait(`document.querySelector("[data-dictation-time]").textContent === "0:01"`);
		await b.escape();
		await state(b, "idle");
		assert.equal((await b.text("[data-message]")).includes("country"), false);
		assert.equal(await b.evaluate(`document.activeElement.closest("[data-message]") !== null`), true);

		await shortcut(b);
		await state(b, "recording");
		await b.wait(`document.querySelector("[data-dictation-time]").textContent === "0:05"`);
		await shortcut(b);
		await state(b, "idle");
		await b.wait(`document.querySelector("[data-message]").textContent.includes("country")`);
		await b.screenshot(join(SHOTS, "start-screen.png"));
		assert.deepEqual(b.errors, []);
	});
});

it("sends while recording, by the button and by Enter, with what was typed", { skip }, async () => {
	for (const [viewport, by] of [
		[DESKTOP, "button"],
		[DESKTOP, "enter"],
		[PHONE, "button"],
	] as const)
		await opened(ROOT, viewport, "light", async (page, { session, chooseModel }) => {
			const b = page.browser;
			await chooseModel();
			await allowed(b, "granted");
			await page.open(session);
			// Nothing typed: the composer's own Send is disabled then, this one isn't.
			if (by === "enter") await b.type("[data-message]", "Typed");
			await press(b, "start");
			await state(b, "recording");
			assert.equal(await b.evaluate(SENDS), 1, "one Send at a time");
			await b.wait(`document.querySelector("[data-dictation-time]").textContent === "0:05"`);
			await b.screenshot(join(SHOTS, `send-${viewport === PHONE ? "phone" : "desktop"}-${by}.png`));
			if (by === "enter") {
				await b.click("[data-message]");
				await b.enter();
			} else await press(b, "send");
			await state(b, "idle");
			// Sent: in the conversation, and the draft is empty.
			await b.wait(`document.querySelector("[data-message]").textContent.trim() === ""`);
			await b.wait(`/${by === "enter" ? "Typed " : ""}ask not what your country/i.test(document.body.innerText)`);
			await b.wait(`document.body.innerText.includes("Fine.")`);
			// The composer's own is back, once the agent is done and its Stop is gone.
			await b.wait(`${SENDS} === 1`);
			assert.deepEqual(b.errors, []);
		});
});

it("sends nothing when no speech was heard", { skip }, async () => {
	await opened(ROOT, DESKTOP, "light", async (page, { session, chooseModel }) => {
		const b = page.browser;
		await chooseModel();
		await allowed(b, "granted");
		await page.open(session);
		await b.type("[data-message]", "Keep me");
		await press(b, "start");
		await state(b, "recording");
		// The voice starts after half a second.
		await press(b, "send");
		await b.wait(`${PROBLEM}?.innerText.includes("No speech")`);
		assert.equal((await b.text("[data-message]")).trim(), "Keep me");
	});
});

it("says why the microphone can't be used", { skip }, async () => {
	await opened(ROOT, PHONE, "light", async (page, { session, chooseModel }) => {
		const b = page.browser;
		await chooseModel();
		await allowed(b, "denied");
		await page.open(session);
		await press(b, "start");
		await b.wait(`${PROBLEM}?.innerText.includes("The microphone is blocked")`);
		await b.settled("[data-dictation-problem]");
		await b.screenshot(join(SHOTS, "phone-denied.png"));
		await b.click("[data-dictation-problem] button");
		await b.wait(`${PROBLEM} === null`);
		// A page without HTTPS: a stand-in for the browser's own answer, as this server is on localhost.
		await b.evaluate(`void Object.defineProperty(window, "isSecureContext", { value: false })`);
		await press(b, "start");
		await b.wait(`${PROBLEM}?.innerText.includes("https://")`);
	});
});

it("stops by itself at the limit and keeps the words", { skip }, async () => {
	await opened(SHORT, DESKTOP, "dark", async (page, { session, chooseModel }) => {
		const b = page.browser;
		await chooseModel();
		await allowed(b, "granted");
		await page.open(session);
		await press(b, "start");
		await b.wait(`document.querySelector("[data-message]").textContent.includes("not what your country")`);
		await b.wait(`${PROBLEM}?.innerText.includes("stopped")`);
		assert.deepEqual(b.errors, []);
	});
});

const PROBLEM = `document.querySelector("[data-dictation-problem]")`;
const LOUD = `[...document.querySelectorAll('[data-dictation="recording"] [aria-hidden] > span')].some((bar) => Number(/scaleY\\((.*)\\)/.exec(bar.style.transform)?.[1]) > 0.4)`;
const SENDS = `[...document.querySelectorAll('[data-composer-send], [data-dictation-press="send"]')].filter((one) => one.offsetParent !== null).length`;
type Page = Opened["browser"];

const press = (b: Page, what: "start" | "stop" | "send" | "discard") => b.click(`[data-dictation-press="${what}"]`);
const state = (b: Page, now: string) => b.wait(`document.querySelector('[data-dictation="${now}"]') !== null`);
const allowed = (b: Page, setting: "granted" | "denied") =>
	b.call("Browser.setPermission", { permission: { name: "microphone" }, setting, browserContextId: b.context });

async function arrowLeft(b: Page): Promise<void> {
	const key = { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 };
	await b.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
	await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

async function shortcut(b: Page): Promise<void> {
	// Ctrl and Shift.
	const key = { key: "D", code: "KeyD", windowsVirtualKeyCode: 68, modifiers: 2 | 8 };
	await b.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
	await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

type Places = {
	readonly session: string;
	readonly start: string;
	readonly settings: string;
	readonly chooseModel: () => Promise<unknown>;
};

/** A server with a project, a session in it and the test's model, its page signed in as the owner. */
async function opened(
	root: string,
	viewport: Opened["browser"] extends never ? never : typeof DESKTOP,
	colorScheme: "light" | "dark",
	run: (page: Opened, places: Places) => Promise<void>,
): Promise<void> {
	const page = await openPage(
		{ plugins: [root, TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme, allowWarnings: "the test model" },
		context,
	);
	try {
		const { server: t } = page;
		const by = { kind: "person", person: page.as.person } as const;
		const make = (parent: WorkspaceId, kind: typeof Project | typeof SessionWorkspace, name: string, input: object) =>
			t.host.root(
				async (ctx) =>
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							kind as typeof Project,
							{ workspace: parent, name, input: input as never, by },
							ctx,
						)
					).workspace,
				context,
			);
		const { pi, thing } = await t.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: DictationSettings.name });
			return {
				pi: await (await ctx.get(Things, {})).pi({}, ctx),
				thing: await until(one.thing, (id) => id !== "", within("the settings", ctx)),
			};
		}, context);
		const project = await make(pi, Project, "Home", { folder: ids.folder(folder) });
		const provider = await testModelProvider(t, { workspace: project, by: page.as, script: ["Fine."] }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" };
		const session = await make(project, SessionWorkspace, "Notes", { model });
		await run(page, {
			session: `/w/${pi}/${project}/${session}`,
			start: `/w/${pi}/${project}`,
			settings: `/w/${pi}/t/${thing}/settings`,
			chooseModel: () =>
				t.host.root(
					async (ctx) => {
						const held = await ctx.get(DictationSettings.contract, { workspace: pi, thing: thing as never });
						return held.setFolder!({ folder: MODEL_FOLDER }, ctx);
					},
					context as Context,
					{ principal: page.as },
				),
		});
	} finally {
		await page.close(context);
	}
}
