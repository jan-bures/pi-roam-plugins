// A real server with the plugin, a clock the test sets, one project whose sessions run a scripted model.
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	targetPath,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { type Draft, type Schedule, ScheduleBook, SchedulesPageKind } from "../plugin/contract.ts";

export { context };
export const PLUGINS = [
	fileURLToPath(new URL("../plugin/", import.meta.url)),
	fileURLToPath(new URL("./clock-plugin/", import.meta.url)),
	TEST_MODEL_PROVIDER,
];
export type Root = Ctx<PiRoamPrincipal>;
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const KEY = Symbol.for("schedules-test-clock");
const clock = globalThis as unknown as Record<symbol, EpochMs>;
export const setClock = (at: number | string) => {
	clock[KEY] = (typeof at === "string" ? Date.parse(at) : at) as EpochMs;
};
export const now = () => clock[KEY]!;

export async function project(t: TestServer, owner: PagePerson, folder: string, script: readonly string[]) {
	const by = { kind: "person", person: owner.person } as const;
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		// A secret kept before Pi's vault is there is refused: only a new Pi's first moments.
		await until((await ctx.get(OneThing, { kind: FileVaultKind.name })).thing, (id) => id !== "", ctx);
		const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const input = { folder: ids.folder(folder), model };
		const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx);
		return { pi, place: workspace, model };
	}, context);
}

export async function session(t: TestServer, owner: PagePerson, place: WorkspaceId, name: string) {
	return t.host.root(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: place, name, input: {}, by },
			ctx,
		);
		return made.workspace as unknown as SessionId;
	}, context);
}

export async function as<T>(t: TestServer, who: PiRoamPrincipal, fn: (ctx: Root) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}

export const book = <T>(
	t: TestServer,
	who: PiRoamPrincipal,
	fn: (book: Awaited<ReturnType<typeof bookOf>>, ctx: Root) => Promise<T>,
) => as(t, who, async (ctx) => fn(await bookOf(ctx), ctx));
const bookOf = (ctx: Root) => ctx.get(ScheduleBook, {});

export const save = (t: TestServer, who: PiRoamPrincipal, draft: Draft, id?: string) =>
	book(t, who, (held, ctx) => held.save({ draft, ...(id === undefined ? {} : { id }) }, ctx));
export const list = (t: TestServer, who: PiRoamPrincipal): Promise<Schedule[]> =>
	book(t, who, (held, ctx) => held.list({}, ctx));

/** What session `session`'s agent answered last, and who asked. */
export const answers = (t: TestServer, session: SessionId) =>
	t.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).answer({ entries: 50 }, ctx), context);

/** Waits until `read` answers something. */
export async function eventually<T>(what: string, read: () => Promise<T | undefined | false>): Promise<T> {
	const end = performance.now() + 30_000;
	for (;;) {
		const found = await read();
		if (found !== undefined && found !== false) return found;
		if (performance.now() > end) throw new Error(`waited 30 s for ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

export const folder = () => mkdtemp(join(tmpdir(), "schedules-"));
export const removed = (path: string) => rm(path, { recursive: true, force: true });

/** Whether a file of the server's data holds `text`: what a session was sent is stored there. */
export async function stored(t: TestServer, text: RegExp): Promise<boolean> {
	for (const entry of await readdir(t.dataDir, { recursive: true, withFileTypes: true }))
		if (entry.isFile() && text.test((await readFile(join(entry.parentPath, entry.name))).toString("latin1")))
			return true;
	return false;
}

/** The Schedules page's address, once its thing is made. */
export const pagePath = (t: TestServer): Promise<string> =>
	t.host.root(async (ctx) => {
		const held = await ctx.get(OneThing, { kind: SchedulesPageKind.name });
		const thing = await until(held.thing, (id) => id !== "", ctx);
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		return targetPath([pi], { kind: "thing", workspace: pi, thing });
	}, context);

/** `folder`'s plugin (another builder's, beside this one) under a name of its own: a server names one by its folder. */
export async function besideAs(name: string): Promise<{ readonly path: string; remove(): Promise<void> }> {
	const parent = await mkdtemp(fileURLToPath(new URL("../.look-", import.meta.url)));
	const path = join(parent, name);
	await cp(fileURLToPath(new URL(`../../${name}/plugin/`, import.meta.url)), path, { recursive: true });
	return { path, remove: () => rm(parent, { recursive: true, force: true }) };
}
