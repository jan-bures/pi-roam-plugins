// A real session for the browser tests: a repository, two subagents at work, one done and one archived.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
	callAnswer,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { repositoryIn } from "./repository.ts";

const PLUGIN = fileURLToPath(new URL("../plugin/", import.meta.url));
/** The stand-in contributor's folder. */
export const STUB = fileURLToPath(new URL("./sections-stub/", import.meta.url));

/** Rows of text wide enough to fill the chat's column. */
export const PROSE = "The landing burn is settled: two centre engines light first, then all thirteen. ".repeat(4);

export async function sessionPage(viewport: Viewport, beside: readonly string[], prose = PROSE) {
	const parent = await mkdtemp(join(tmpdir(), "pi-details-page-"));
	const folder = ids.folder(await repositoryIn(join(parent, "starship")));
	const page = await openPage(
		{
			plugins: [PLUGIN, TEST_MODEL_PROVIDER, ...beside],
			as: owner,
			viewport,
			allowWarnings: "the test model",
		},
		context,
	);
	const close = async () => {
		await page.close(context);
		await rm(parent, { recursive: true, force: true });
	};
	try {
		const { server: t } = page;
		const by = { kind: "person", person: page.as.person } as const;
		const { pi, home } = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const root = await things.pi({}, ctx);
			const made = await makeWorkspace(
				things,
				Project,
				{ workspace: root, name: "Anim", input: { folder }, by },
				ctx,
			);
			return { pi: root, home: made.workspace };
		}, context);
		const provider = (name: string, script: readonly string[]) =>
			testModelProvider(t, { workspace: home, by: page.as, name, script }, context);
		const model = ids.model("faux-1");
		const quick = await provider("Quick", ["Done."]);
		const slow = await provider("Slow", [callAnswer("bash", { command: "sleep 100" })]);
		const spawn = (name: string, from: string, more: string) =>
			`await tools.pi__subagents__tools__spawn({ name: "${name}", task: "Go.", model: { provider: "${from}", model: "${model}", thinking: "off" }, ${more} });`;
		const code = [
			spawn("old-plan", quick, "once: true"),
			spawn("flight-timeline", quick, "wait: true"),
			spawn("v3-staging-and-satellites", slow, ""),
			spawn("launch-tower", slow, ""),
		].join("\n");
		const main = await provider("Main", [callAnswer("codemode", { code }), prose]);
		const { workspace } = await t.host.root(
			async (ctx) =>
				makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{
						workspace: home,
						name: "Starship V3 and Pad 2",
						input: { model: { provider: main, model, thinking: "off" } },
						by,
					},
					ctx,
				),
			context,
		);
		const session = sessionOf(workspace);
		await (await t.client(page.as, context)).root(async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const conversation = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
			const feed = await ctx.get(AgentConversation, { session, conversation });
			await withTicks(feed, "send")!.submit(
				{ parts: ["Model the frost on the booster."], whenBusy: "steer", requestId: uuidv7() },
				ctx,
			);
		}, context);
		await page.open(`/w/${pi}/${home}/${workspace}`);
		return { page, browser: page.browser, folder, close };
	} catch (error) {
		await close();
		throw error;
	}
}
