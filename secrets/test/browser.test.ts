// The card in a real page, on a real session: what a person sees and types, and that the value goes nowhere else.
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

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));
const MARKER = "sk-marker-7f3a9c1e5b";
const CODE = `return await tools.local__secrets__tools__request({
	label: "OpenRouter API key",
	why: "To run the summary script. A key with a small spending limit is enough.",
	url: "https://openrouter.ai/keys",
	fields: [{ name: "OPENROUTER_API_KEY" }, { name: "ORG", label: "Organisation", secret: false, optional: true }],
});`;

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["phone", PHONE, "dark"],
] as const) {
	it(`asks, masks, saves and closes (${name})`, { skip: BROWSER_SKIP }, async () => {
		const folder = ids.folder(await mkdtemp(join(tmpdir(), "pi-secrets-page-")));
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
			const provider = await testModelProvider(
				t,
				{
					workspace: home,
					by: page.as,
					script: [callAnswer("codemode", { code: CODE }), "I asked for the key.", "Thanks."],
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
							{ workspace: home, name: "Summaries", input: { model }, by },
							ctx,
						)
					).workspace,
				context,
			);
			const session = sessionOf(workspace);
			await (await t.client(page.as, context)).root(async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
				const feed = await ctx.get(AgentConversation, { session, conversation: main });
				await withTicks(feed, "send")!.submit(
					{ parts: ["Summarise my notes."], whenBusy: "steer", requestId: uuidv7() },
					ctx,
				);
			}, context);
			await page.open(`/w/${pi}/${home}/${workspace}`);
			await wait(b, `document.querySelector('input[type="password"]') !== null`);
			await shot(b, `secret-${name}-open.png`);
			assert.equal(
				await b.evaluate(`document.querySelector('a[href="https://openrouter.ai/keys"]')?.rel`),
				"noopener noreferrer",
			);
			assert.equal(await b.evaluate(SAVE_DISABLED), true, "nothing typed: nothing to save");
			await b.type('input[type="password"]', MARKER);
			await wait(b, `!(${SAVE_DISABLED})`);
			await b.evaluate(`document.querySelector('button[aria-label="Show OPENROUTER_API_KEY"]').click()`);
			await wait(b, `document.querySelector('input[type="password"]') === null`);
			await b.evaluate(`document.querySelector('button[aria-label="Hide OPENROUTER_API_KEY"]').click()`);
			await wait(b, `document.querySelector('input[type="password"]') !== null`);
			await shot(b, `secret-${name}-typed.png`);
			await b.evaluate(`${SAVE}.click()`);
			await wait(b, `document.querySelector('input[type="password"]') === null`);
			await wait(b, `document.body.innerText.includes("Thanks.")`);
			await shot(b, `secret-${name}-saved.png`);
			assert.equal(await b.evaluate(`document.documentElement.outerHTML.includes("${MARKER}")`), false);
			assert.deepEqual(await holding(t.dataDir, MARKER), []);
			assert.notDeepEqual(await holding(t.dataDir, "OpenRouter API key"), [], "the search finds what is stored");
			assert.equal((await holding(t.home, MARKER)).length, 1);
		} finally {
			await page.close(context);
			await rm(folder, { recursive: true, force: true });
		}
	});
}

const SAVE = `[...document.querySelectorAll("button")].find((one) => one.textContent.trim() === "Save securely")`;
const SAVE_DISABLED = `(${SAVE}.disabled || ${SAVE}.getAttribute("aria-disabled") === "true")`;
type Page = Awaited<ReturnType<typeof openPage>>["browser"];

async function wait(b: Page, condition: string): Promise<void> {
	await b.wait(condition);
}

async function shot(b: Page, file: string): Promise<void> {
	await b.screenshot(join(SHOTS, file));
}

async function holding(root: string, text: string): Promise<string[]> {
	const found: string[] = [];
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const path = join(entry.parentPath, entry.name);
		if ((await readFile(path)).includes(text)) found.push(path);
	}
	return found;
}
