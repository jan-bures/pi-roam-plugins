// Side chats as a person uses them, in a real page on a real session.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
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

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));
const ANSWER = "The build failed because `sharp` has no prebuilt binary for this Node version.";
const SIDE = "**Yes.** Pinning `sharp` to 0.33 would do, as its binaries cover Node 26.";

type Page = Awaited<ReturnType<typeof openPage>>;

/** A page on a session whose agent answered once; `main` its conversation's entries as text. */
async function onSession(
	options: Pick<Parameters<typeof openPage>[0], "viewport" | "colorScheme">,
	plugins: readonly string[],
	run: (page: Page, main: () => Promise<string>, path: string) => Promise<void>,
) {
	const folder = ids.folder(await mkdtemp(join(tmpdir(), "side-chat-page-")));
	const page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER, ...plugins], as: owner, allowWarnings: "the test model", ...options },
		context,
	);
	try {
		const { server: t } = page;
		const by = { kind: "person", person: page.as.person } as const;
		const { pi, home } = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const made = await makeWorkspace(things, Project, { workspace: pi, name: "Home", input: { folder }, by }, ctx);
			return { pi, home: made.workspace };
		}, context);
		const provider = await testModelProvider(t, { workspace: home, by: page.as, script: [ANSWER, SIDE] }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const workspace = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ workspace: home, name: "Fix the build", input: { model }, by },
						ctx,
					)
				).workspace,
			context,
		);
		const session = sessionOf(workspace);
		const client = await t.client(page.as, context);
		const main = await client.root(async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const key = (await until(agent.main, (found) => found !== null, within("the chat", ctx)))!;
			const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: key }), "send")!;
			await feed.submit({ parts: ["Why did it fail?"], whenBusy: "steer", requestId: uuidv7() }, ctx);
			return key;
		}, context);
		const path = `/w/${pi}/${home}/${workspace}`;
		await page.open(path);
		await page.browser.wait(`${MAIN}?.innerText.includes("prebuilt binary")`);
		await page.browser.wait(`${button("Ask in side chat")} !== undefined`);
		await run(
			page,
			() =>
				client.root(async (ctx) => {
					const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
					return JSON.stringify((await feed.entries({ limit: 100 }, ctx)).items);
				}, context),
			path,
		);
		assert.deepEqual(t.errors, []);
	} finally {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	}
}

const MAIN = `[...document.querySelectorAll("[data-transcript]")].find((one) => one.closest("[data-side-chat]") === null)`;
const FIELD = "[data-message]";
/** The field of the main chat's composer, or of a side pane's. */
const field = (where: "main" | "side") =>
	`[...document.querySelectorAll("${FIELD}")].find((one) => (one.closest("[data-side-chat], [data-side-chat-start]") !== null) === ${where === "side"} && one.offsetParent !== null)`;
const button = (label: string, within = "document") =>
	`[...(${within})?.querySelectorAll("button") ?? []].find((one) => (one.getAttribute("aria-label") ?? one.textContent).trim() === "${label}" && one.offsetParent !== null)`;

async function write(b: Page["browser"], where: "main" | "side", text: string): Promise<void> {
	await b.wait(`${field(where)} !== undefined`);
	await b.evaluate(`${field(where)}.focus()`);
	await b.evaluate(`document.querySelector("[data-typing]")?.removeAttribute("data-typing")`);
	await b.evaluate(`${field(where)}.setAttribute("data-typing", "")`);
	await b.type("[data-typing]", text);
}

const shot = (b: Page["browser"], name: string) => b.screenshot(join(SHOTS, `${name}.png`));

it("desktop: /btw and Enter, a reload, Add to chat, the list, a delete", { skip: BROWSER_SKIP }, async () => {
	await onSession({ viewport: DESKTOP, colorScheme: "light" }, [], async (page, main, path) => {
		const { browser: b } = page;
		const before = await main();
		await write(b, "main", "/");
		await b.wait(`document.body.innerText.includes("Ask on the side; the agent keeps working")`);
		await shot(b, "desktop-list");
		await write(b, "main", "btw would pinning it help?");
		await b.enter();
		await b.wait(`document.querySelector("[data-side-chat]")?.innerText.includes("Pinning")`);
		await b.wait(`${button("Add to chat")} !== undefined`);
		assert.equal(await b.evaluate(`${field("main")}.innerText.trim()`), "");
		assert.equal(
			await b.evaluate(`document.querySelector("[data-side-chat-read-only]").innerText.trim()`),
			"Can read, not change",
		);
		await shot(b, "desktop-side-chat");
		assert.equal(await main(), before);

		await b.reload();
		await b.wait(`document.querySelector("[data-side-chat]")?.innerText.includes("Pinning")`);
		await b.wait(`${button("Add to chat")} !== undefined`);
		await b.evaluate(`${button("Add to chat")}.click()`);
		await b.wait(`${field("main")}?.innerText.includes("Pinning")`);
		await shot(b, "desktop-added");

		// The command alone, in capitals as a phone may write it, opens the start page and sends nothing.
		await b.evaluate(`${field("main")}.focus()`);
		await b.evaluate(`document.execCommand("selectAll")`);
		await b.evaluate(`document.execCommand("delete")`);
		await write(b, "main", "/Aside ");
		await b.enter();
		await b.wait(`document.querySelector("[data-side-chat-start] [data-side-chat-rows]") !== null`);
		await shot(b, "desktop-start");
		await b.evaluate(`document.querySelector("[data-side-chat-rows] button").click()`);
		await b.wait(`${button("Delete side chat")} !== undefined`);
		await b.evaluate(`${button("Delete side chat")}.click()`);
		await b.wait(`${button("Delete")} !== undefined`);
		await b.evaluate(`${button("Delete")}.click()`);
		await b.wait(`document.querySelector("[data-side-chat], [data-side-chat-start]") === null`);
		assert.equal(await b.evaluate(`document.body.innerText.includes("was deleted")`), false);
		await shot(b, "desktop-deleted");
		assert.equal(await main(), before, "nothing of all this reached the main chat");

		// Anything else still goes there.
		await write(b, "main", "Thanks");
		await b.enter();
		await b.wait(`${MAIN}?.innerText.includes("Thanks")`);

		// Before there is a session there is nothing to ask about: said, and no session made of it.
		await page.open(path.slice(0, path.lastIndexOf("/")));
		await write(b, "main", "/btw hello");
		await b.enter();
		await b.wait(`document.body.innerText.includes("A side chat needs a chat to ask about")`);
		assert.equal(await b.evaluate(`${field("main")}.innerText.trim()`), "/btw hello");
	});
});

it("desktop, dark: selected words go into a new side chat", { skip: BROWSER_SKIP }, async () => {
	await onSession({ viewport: DESKTOP, colorScheme: "dark" }, [], async ({ browser: b }, main) => {
		const before = await main();
		await b.evaluate(
			`(() => { const code = document.querySelector("article code"); document.getSelection().selectAllChildren(code); })()`,
		);
		await b.evaluate(`${button("Ask in side chat")}.click()`);
		await b.wait(`${field("side")}?.innerText.includes("sharp")`);
		assert.doesNotMatch(await b.evaluate<string>(`${field("side")}.innerText`), /prebuilt/);
		await write(b, "side", "what is this?");
		await shot(b, "desktop-dark-ask");
		await b.enter();
		await b.wait(`document.querySelector("[data-side-chat]")?.innerText.includes("Pinning")`);
		await b.wait(`${button("Add to chat")} !== undefined`);
		assert.equal(await b.evaluate(`document.querySelector("[data-side-chat-start]")`), null);
		assert.equal(await b.evaluate(`${button("Close Side chat")} === undefined`), true, "the start tab is gone");
		await shot(b, "desktop-dark-side-chat");
		assert.equal(await main(), before);
	});
});

for (const colorScheme of ["light", "dark"] as const)
	it(`phone, ${colorScheme}: the Send button, then Add to chat`, { skip: BROWSER_SKIP }, async () => {
		await onSession({ viewport: PHONE, colorScheme }, [], async ({ browser: b }, main) => {
			const before = await main();
			await write(b, "main", "/btw would pinning it help?");
			await shot(b, `phone-${colorScheme}-typed`);
			await b.evaluate(`${button("Send")}.click()`);
			await b.wait(`document.querySelector("[data-side-chat]")?.innerText.includes("Pinning")`);
			await b.wait(`${button("Add to chat")} !== undefined`);
			await shot(b, `phone-${colorScheme}-side-chat`);
			await b.evaluate(`${button("All side chats")}.click()`);
			await b.wait(`document.querySelector("[data-side-chat-start] [data-side-chat-rows]") !== null`);
			await shot(b, `phone-${colorScheme}-start`);
			await b.evaluate(`document.querySelector("[data-side-chat-rows] button").click()`);
			await b.wait(`${button("Add to chat")} !== undefined`);
			await b.evaluate(`${button("Add to chat")}.click()`);
			await b.wait(`${field("main")}?.innerText.includes("Pinning")`);
			await shot(b, `phone-${colorScheme}-added`);
			assert.equal(await main(), before);
		});
	});

const DETAILS = fileURLToPath(new URL("../../details/plugin/", import.meta.url));

it("the details panel lists them", { skip: BROWSER_SKIP || !existsSync(join(DETAILS, "web.tsx")) }, async (test) => {
	// The test server links plugins by their folder's name, and both are called `plugin`.
	const copies = await mkdtemp(join(tmpdir(), "side-chat-details-"));
	test.after(() => rm(copies, { recursive: true, force: true }));
	const details = join(copies, "details");
	await cp(DETAILS, details, { recursive: true });
	await onSession({ viewport: DESKTOP, colorScheme: "light" }, [details], async ({ browser: b }) => {
		for (const question of ["one", "two", "three", "four", "five"]) {
			await write(b, "main", `/btw question ${question}`);
			await b.enter();
			await b.wait(`document.querySelector("[data-side-chat]")?.innerText.includes("question ${question}")`);
		}
		await b.evaluate(
			`window.dispatchEvent(new KeyboardEvent("keydown", { key: "i", code: "KeyI", ctrlKey: true, bubbles: true }))`,
		);
		await b.wait(`document.querySelector("[data-side-chat-section]") !== null`);
		const rows = `[...document.querySelectorAll("[data-side-chat-section] li")].map((one) => one.innerText)`;
		assert.equal(await b.evaluate(`${rows}.length`), 4);
		assert.match(await b.evaluate<string>(`${rows}[0]`), /question five/);
		await shot(b, "details");
		await b.evaluate(`${button("Show all", `document.querySelector("[data-side-chat-section]")`)}.click()`);
		await b.wait(`${rows}.length === 5`);
		await b.evaluate(`document.querySelector("[data-side-chat-section] li:last-of-type button").click()`);
		await b.wait(`document.querySelector("[data-side-chat]")?.innerText.includes("question one")`);
	});
});
