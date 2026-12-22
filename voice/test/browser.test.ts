// A call in a real page, with a stand-in for OpenAI's side: the page's connection is a fake the test speaks through, and
// the plugin's copy dials nobody.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	person,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { Calls, HangUp } from "../plugin/contract.ts";

const ROOT = fileURLToPath(new URL("../plugin/", import.meta.url));
const folder = await mkdtemp(join(tmpdir(), "voice-page-"));
const COPY = join(folder, "voice-copy");

before(async () => {
	await cp(ROOT, COPY, { recursive: true });
	const server = await readFile(join(COPY, "server.ts"), "utf8");
	await writeFile(
		join(COPY, "server.ts"),
		server.replace("await runtime.value.host.root(token, ctx)", 'await Promise.resolve({ token: "test" })'),
	);
	const dial = await readFile(join(COPY, "dial.ts"), "utf8");
	await writeFile(
		join(COPY, "dial.ts"),
		dial.replace(
			"const account = accountOf(token);",
			'if (offer === "v=fake") return { answer: `v=$' +
				'{before.map((one) => one.text).join("|")}` };\n\tconst account = accountOf(token);',
		),
	);
});
after(() => rm(folder, { recursive: true, force: true }));

const FAKES = `void (() => {
	window.sent = [];
	window.media = { stopped: 0 };
	const track = Object.assign(new EventTarget(), { enabled: true, stop: () => media.stopped++ });
	media.track = track;
	navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [track], getAudioTracks: () => [track] });
	window.RTCPeerConnection = class extends EventTarget {
		iceGatheringState = "complete";
		connectionState = "connected";
		addTrack() {}
		createDataChannel() {
			window.channel = Object.assign(new EventTarget(), { readyState: "open", send: (data) => sent.push(JSON.parse(data)) });
			return window.channel;
		}
		async createOffer() { return { type: "offer", sdp: "v=fake" }; }
		async setLocalDescription(offer) { this.localDescription = offer; }
		async setRemoteDescription({ sdp }) { window.answered = sdp; }
		close() { window.hungUp = true; }
	};
	window.service = (event) => channel.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) }));
})()`;

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["phone", PHONE, "dark"],
] as const)
	it(`calls the chat's agent (${name})`, { skip: BROWSER_SKIP }, async () => {
		const page = await openPage(
			{ plugins: [COPY, TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme, allowWarnings: "the test model" },
			context,
		);
		try {
			const { browser: b, server: t } = page;
			const by = { kind: "person", person: page.as.person } as const;
			const make = (
				parent: WorkspaceId,
				kind: typeof Project | typeof SessionWorkspace,
				name: string,
				input: object,
			) =>
				t.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					const made = { workspace: parent, name, input: input as never, by };
					return (await makeWorkspace(things, kind as typeof Project, made, ctx)).workspace;
				}, context);
			const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			const project = await make(pi, Project, "Home", { folder: ids.folder(folder) });
			const script = ["There are 212 tests, and `all` pass."];
			const provider = await testModelProvider(t, { workspace: project, by: page.as, script }, context);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" };
			const session = await make(project, SessionWorkspace, "Notes", { model });
			await page.open(`/w/${pi}/${project}/${session}`);
			await b.wait(`document.querySelector('[data-voice-call="off"]') !== null`);
			await b.evaluate(FAKES);
			await b.click("[data-voice-call]");
			await b.wait(`window.answered !== undefined && document.querySelector('[data-voice-bar="calling"]') !== null`);
			await b.evaluate(`service({ type: "session.started", session: {} })`);
			await b.wait(`document.querySelector('[data-voice-bar="on"]') !== null`);

			// Small talk stays in the call; a request goes to the agent with it.
			const turn = (id: string, role: string, transcript: string) =>
				b.evaluate(
					`["turn.created", "turn.done"].forEach((type) => service({ type, turn: ${JSON.stringify({ id, role, transcript })} }))`,
				);
			await turn("a", "assistant", "Hi! What shall we do?");
			await b.wait(
				`document.querySelector('[data-voice-line="assistant"]').textContent.includes("What shall we do")`,
			);
			const words = "Count our tests, please.";
			const content = [{ type: "input_text", text: words }];
			const item = { id: "item_1", type: "delegation", target: "client", user_bidi_turn_id: "b", content };
			await b.evaluate(`service(${JSON.stringify({ type: "delegation.created", item })})`);
			// The same words again under another id, as the service at times does.
			await b.evaluate(
				`service(${JSON.stringify({ type: "delegation.created", item: { ...item, id: "item_2" } })})`,
			);
			await turn("b", "user", words);
			await b.wait(`document.querySelector("[data-transcript], main")?.innerText.includes("Hi! What shall we do?")`);
			await b.wait(`sent.some((one) => one.type === "delegation.context.append" && one.channel === "speakable")`);
			assert.deepEqual(await b.evaluate(`sent.filter((one) => one.channel === "speakable")`), [
				{
					type: "delegation.context.append",
					delegation_item_id: "item_1",
					channel: "speakable",
					content: [{ type: "input_text", text: "There are 212 tests, and all pass." }],
				},
			]);
			await turn("c", "assistant", "There are 212 tests, and they all pass.");
			await b.screenshot(join(SHOTS, `voice-${name}.png`));

			await b.click("[data-voice-mute]");
			await b.wait(`media.track.enabled === false`);

			// It goes on elsewhere, and ends where it is ended.
			if (name === "desktop") await b.click("[data-voice-hang-up]");
			else await turn("d", "assistant", "Bye, Jan. Talk to you later!");
			await b.wait(`document.querySelector("[data-voice-bar]") === null`);
			await b.wait(`window.hungUp === true && media.stopped === 1`);
			assert.equal(await b.evaluate(`sent.at(-1).type`), "session.close");

			// The next call knows the chat; the service ending it is said.
			await b.click("[data-voice-call]");
			await b.wait(`window.answered.includes("Count our tests")`);
			await b.evaluate(`channel.dispatchEvent(new Event("close"))`);
			await b.wait(`document.querySelector('[data-voice-ending="ended"]') !== null`);

			// The agent ends a call: only the session's own may ask.
			await b.click("[data-voice-call]");
			await b.evaluate(`service({ type: "session.started", session: {} })`);
			await b.wait(`document.querySelector('[data-voice-bar="on"]') !== null`);
			const ask = (ctx: Ctx<PiRoamPrincipal>) =>
				ctx
					.get(HangUp, { session: session as string as SessionId })
					.then((one) => one.ask({ afterAnswer: false }, ctx));
			await assert.rejects(async () => (await t.client(page.as, context)).root(ask, context));
			await new Promise((resolve) => setTimeout(resolve, 500));
			await t.host.root(ask, context, { principal: { kind: "worker", session: session as string as SessionId } });
			await b.wait(`document.querySelector("[data-voice-bar]") === null`);
			assert.deepEqual(b.errors, []);
		} finally {
			await page.close(context);
		}
	});

it("dials for the owner alone, and says when there is no plan", async () => {
	const { testServer, owner: machineOwner } = await import("@earendil-works/pi-roam/v1/testing");
	const t = await testServer({ plugins: [ROOT] }, context);
	try {
		const dial = async (who: Awaited<ReturnType<typeof machineOwner>>) =>
			(await t.client(who, context)).root(
				async (ctx) => (await ctx.get(Calls, {})).dial({ offer: "v=0", before: [] }, ctx),
				context,
			);
		assert.deepEqual(await dial(await machineOwner(t, context)), { answer: "", refused: "noPlan" });
		await assert.rejects(dial(await person(t, { name: "Eve" }, context)));
	} finally {
		await t.close(context);
	}
});
