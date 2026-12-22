// Real model providers of a test Pi, signed in with fake credentials.
import { type Context, until } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ACCOUNT, CLAUDE_TOKEN, CODEX_TOKEN, GO_KEY } from "./fakes.ts";

const oauth = (access: string) => ({
	type: "oauth" as const,
	access,
	refresh: "MARKER-refresh",
	expires: Date.now() + 24 * 60 * 60 * 1000,
});

export const CREDENTIALS = {
	anthropic: oauth(CLAUDE_TOKEN),
	"openai-codex": { ...oauth(CODEX_TOKEN), accountId: ACCOUNT },
	"opencode-go": { type: "api_key" as const, key: GO_KEY },
	xai: oauth("MARKER-xai"),
};

export async function signIn(
	t: Pick<TestServer, "host">,
	owner: PagePerson,
	providerType: keyof typeof CREDENTIALS,
	name: string,
	context: Context,
) {
	const Kind = builtInKindOf(providerType)!;
	return t.host.root(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
		const things = await ctx.get(Things, {});
		const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
		const attempt = await signIns.hold({ flow: flowOf(Kind), credential: CREDENTIALS[providerType] }, ctx);
		const { thing } = await makeThing(
			things,
			Kind,
			{
				workspace: await things.pi({}, ctx),
				name,
				input: { attempt },
				by: { kind: "person", person: owner.person },
			},
			ctx,
		);
		return thing;
	}, context);
}
