// Who learns how a branch stands to its upstream: a person who may use the machine, nobody else.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BranchTracking } from "../plugin/contract.ts";
import { repositoryIn } from "./repository.ts";

const PLUGIN = fileURLToPath(new URL("../plugin/", import.meta.url));

it("answers a person who may use the machine, null for one who only reads, and refuses a stranger", async () => {
	const parent = await mkdtemp(join(tmpdir(), "pi-details-server-"));
	const folder = ids.folder(await repositoryIn(join(parent, "starship")));
	const t = await testServer({ plugins: [PLUGIN] }, context);
	try {
		const me = await owner(t, context);
		const by = { kind: "person", person: me.person } as const;
		const { session, machine } = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const home = await makeWorkspace(things, Project, { workspace: pi, name: "Anim", input: { folder }, by }, ctx);
			const made = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: home.workspace, name: "Starship", input: {}, by },
				ctx,
			);
			const devices = await ctx.get(ThingsList, { workspace: made.workspace, kind: ThisDevice.name, from: "" });
			const list = await until(devices.list, ({ rows }) => rows.length > 0, within("This device", ctx));
			return { session: sessionOf(made.workspace), machine: list.rows[0]!.thing as MachineId };
		}, context);
		const read = async (who: typeof me, at: string) =>
			(await t.client(who, context)).root(
				async (ctx) => (await ctx.get(BranchTracking, { session })).read({ at: { machine, folder: at } }, ctx),
				context,
			);
		assert.deepEqual(await read(me, folder), { ahead: 2, behind: 1 });
		assert.equal(await read(me, parent), null, "no repository");
		assert.equal(await read(me, join(parent, "missing")), null, "no folder");
		const reader = await person(t, { name: "Reader", in: [session], role: "participant" }, context);
		assert.equal(await read(reader, folder), null, "Read alone isn't told");
		const stranger = await person(t, { name: "Stranger" }, context);
		await assert.rejects(read(stranger, folder), /forbidden|not present|only people present/i);
	} finally {
		await t.close(context);
		await rm(parent, { recursive: true, force: true });
	}
});
