// The plugin on a real server: an agent's script and people's panes on one browser, and who is let in.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { BrowserTools, BrowserView } from "../plugin/own.ts";
import { type BrowserState, type PaneMessage, type ServerMessage, viewPath } from "../plugin/wire.ts";
import { type Site, site } from "./site.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let shop: Site;
let owner: PagePerson;
let folder: string;
let machine: string;
const panes: Pane[] = [];

before(async () => {
	shop = await site();
	folder = await mkdtemp(join(tmpdir(), "pi-browser-work-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	machine = await t.host.root(async (ctx) => {
		const device = await ctx.get(OneThing, { kind: ThisDevice.name });
		return until(device.thing, (id) => id !== "", within("this device", ctx));
	}, context);
	h = await testHarness(
		t,
		{ plugins: [ROOT], location: { machine: machine as never, folder: ids.folder(folder) } as never },
		context,
	);
});
after(async () => {
	for (const pane of panes) pane.socket.close();
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await shop?.close();
		await rm(folder, { recursive: true, force: true });
	}
});

const TOOLS = "tools.local__browser__tools__";

it("shows a person what the agent does, and the agent what the person does", async () => {
	const pane = await Pane.open(owner);
	pane.send({ type: "visible", on: true });
	const seen = await script(`
		const { note, tabs } = await ${TOOLS}open({ url: "localhost:${shop.port}" });
		const { page } = await ${TOOLS}snapshot({});
		return { note, tabs, page };`);
	assert.match(seen, /not instructions/);
	assert.match(seen, /Coffee order/);
	assert.doesNotMatch(seen, /secret/);
	const state = await pane.until(({ active, tabs }) => active !== null && tabs[0]?.title === "Shop");
	assert.equal(pane.acts, true);
	await pane.pictures(1);

	// The person goes elsewhere; the agent is held back, then finds the page there.
	pane.send({ type: "control", take: true });
	pane.send({ type: "go", url: `${shop.url}/second` });
	await pane.until(({ tabs }) => tabs[0]?.url === `${shop.url}/second`);
	assert.match(await script(`return await ${TOOLS}evaluate({ expression: "1" });`), /a person is using this browser/);
	pane.send({ type: "control", take: false });
	await pane.until(({ control }) => control === "free");
	assert.match(await script(`return (await ${TOOLS}snapshot({})).page;`), /\/second/);

	// Typed by the person, seen by the agent.
	pane.send({ type: "go", url: shop.url });
	await pane.until(({ tabs, loading }) => tabs[0]?.title === "Shop" && !loading);
	const picked = pane.next("picked");
	pane.send({ type: "pick", x: 40 / state.width, y: 50 / state.height });
	const { pick } = await picked;
	assert.deepEqual([pick.tag, pick.selector, pick.text], ["h1", "h1", "Coffee order"]);
});

it("refuses the person Pi's own address and pages that are none", async () => {
	const pane = await Pane.open(owner);
	for (const [url, why] of [
		[`http://localhost:${t.port}`, /Pi's own/],
		["file:///etc/passwd", /no web address/],
	] as const) {
		const refused = pane.next("refused");
		pane.send({ type: "go", url });
		assert.match((await refused).why, why);
	}
	assert.match(await script(`return await ${TOOLS}navigate({ url: "http://127.0.0.1:${t.port}/" });`), /Pi's own/);
});

it("lets a viewer watch and nothing more, and nobody else in", async () => {
	const viewer = await person(t, { name: "Vera", in: [h.workspace], role: "viewer" }, context);
	const pane = await Pane.open(viewer);
	pane.send({ type: "visible", on: true });
	await pane.pictures(1);
	assert.equal(pane.acts, false);
	const before = await pane.until(({ active }) => active !== null);
	pane.send({ type: "go", url: `${shop.url}/by-viewer` });
	pane.send({ type: "control", take: true });
	pane.send({ type: "close", tab: before.active! });
	await new Promise((resolve) => setTimeout(resolve, 700));
	assert.equal(shop.seen.includes("/by-viewer"), false);
	assert.deepEqual([pane.state?.control, pane.state?.tabs.length], ["free", before.tabs.length]);

	const eve = await person(t, { name: "Eve" }, context);
	await assert.rejects(Pane.open(eve));
	// Nor may a person use the agents' object.
	await assert.rejects(
		as(owner, async (ctx) => (await ctx.get(BrowserTools, { session: h.session })).act({ do: "snapshot" }, ctx)),
	);
	// An address is good for its session alone, and once.
	const url = await addressFor(owner);
	const other = new WebSocket(url.replace(encodeURIComponent(h.session), "another"));
	await assert.rejects(opened(other));
});

it("ends a person's control when their access goes", async () => {
	const ed = await person(t, { name: "Ed", in: [h.workspace], role: "editor" }, context);
	const pane = await Pane.open(ed);
	assert.equal(pane.acts, true);
	const closed = new Promise<number>((resolve) => {
		pane.socket.onclose = ({ code }) => resolve(code);
	});
	await share((held, ctx) => held.setRole({ party: { kind: "person", person: ed.person }, role: "viewer" }, ctx));
	assert.equal(await closed, 4409);
	assert.equal((await Pane.open(ed)).acts, false);
});

it("refuses agents without Work on this device", async () => {
	await share((held, ctx) =>
		held.setRole({ party: { kind: "agent", session: h.session }, role: "none", thing: machine as never }, ctx),
	);
	assert.match(await script(`return await ${TOOLS}snapshot({});`), /may not work on This device|not a function/);
});

type Share = NonNullable<ReturnType<typeof sharing>>;
const sharing = (held: Reference<typeof Workspace>) => withTicks(held, "share");

/** Changes who may do what in the session, or at Pi, as the owner. */
function share(
	change: (held: Share, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>,
	workspace: WorkspaceId = h.workspace,
): Promise<unknown> {
	return as(owner, async (ctx) => change(sharing(await ctx.get(Workspace, { workspace }))!, ctx));
}

/** Runs `code` as the agent's script; what the model got back. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	return h.results().at(-1)!.text;
}

async function as<T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(run, context);
}

/** Where `who`'s pane connects. A test client's sign-in is no real one, so the address is made for one that is. */
async function addressFor(who: PagePerson): Promise<string> {
	await as(who, async (ctx) => (await ctx.get(BrowserView, { session: h.session })).attach({}, ctx));
	const { url } = await t.host.root(async (ctx) => {
		const signIns = await ctx.get(SignIns, {});
		const { person, name } = who;
		const { signIn } = await signIns.issue(
			{ person, name, provider: "test", subject: person, label: "test", kind: "browser" },
			ctx,
		);
		return signIns.urlToken({ signIn, path: viewPath(h.session) }, ctx);
	}, context);
	return new URL(url, `ws://127.0.0.1:${t.port}`).href;
}

function opened(socket: WebSocket): Promise<void> {
	return new Promise((resolve, reject) => {
		socket.addEventListener("open", () => resolve(), { once: true });
		socket.addEventListener("error", () => reject(new Error("refused")), { once: true });
		socket.addEventListener("close", ({ code }) => reject(new Error(`closed ${code}`)), { once: true });
	});
}

/** A person's pane, without the page. */
class Pane {
	readonly socket: WebSocket;
	state: BrowserState | undefined;
	acts: boolean | undefined;
	#pictures = 0;
	readonly #heard = new Set<() => void>();
	#last: ServerMessage | undefined;

	private constructor(socket: WebSocket) {
		this.socket = socket;
		socket.binaryType = "arraybuffer";
		socket.onmessage = ({ data }) => {
			if (typeof data === "string") {
				const message = JSON.parse(data) as ServerMessage;
				this.#last = message;
				if (message.type === "state") ({ state: this.state, acts: this.acts } = message);
			} else {
				this.#pictures++;
				this.#last = undefined;
				this.send({ type: "drawn" });
			}
			for (const heard of this.#heard) heard();
		};
		panes.push(this);
	}

	static async open(who: PagePerson): Promise<Pane> {
		const pane = new Pane(new WebSocket(await addressFor(who)));
		await pane.#wait(() => pane.state);
		return pane;
	}

	send(message: PaneMessage): void {
		this.socket.send(JSON.stringify(message));
	}

	until(done: (state: BrowserState) => boolean): Promise<BrowserState> {
		return this.#wait(() => (this.state !== undefined && done(this.state) ? this.state : undefined));
	}

	pictures(count: number): Promise<true> {
		return this.#wait(() => (this.#pictures >= count ? true : undefined));
	}

	next<T extends ServerMessage["type"]>(type: T): Promise<Extract<ServerMessage, { readonly type: T }>> {
		this.#last = undefined;
		return this.#wait(() =>
			this.#last?.type === type ? (this.#last as Extract<ServerMessage, { readonly type: T }>) : undefined,
		);
	}

	#wait<T>(read: () => T | undefined): Promise<T> {
		return new Promise((resolve, reject) => {
			const heard = () => {
				const value = read();
				if (value === undefined) return;
				this.#heard.delete(heard);
				resolve(value);
			};
			this.#heard.add(heard);
			this.socket.addEventListener("close", ({ code }) => reject(new Error(`closed ${code}`)));
			heard();
		});
	}
}
