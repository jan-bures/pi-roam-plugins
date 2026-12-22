// The server side: who may dictate, the route a recording comes in by, and the settings.
//
// A recording is held in memory from the request to the engine's answer and nowhere else. Neither it nor its text is
// logged or stored.

import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	reportError,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Dictation, DictationSettings, type Refusal } from "./contract.ts";
import { Engine, EngineFailure } from "./engine.ts";
import { MAX_BYTES, SAMPLE_BYTES } from "./limits.ts";
import { messages } from "./messages.ts";
import { type ModelFiles, modelIn } from "./model-files.ts";
import { ModelHost, serveModelHost } from "./model-host.ts";
import { CAPTURE_PATH, dictationPlugin } from "./plugin.ts";

/** Recordings on the server at once, the one being transcribed among them: each can be 10 MB. */
const MAX_OPEN = 3;

const STATUS: Record<Refusal, number> = { noModel: 409, memory: 503, busy: 429, tooLong: 413, failed: 500 };

const TRANSCRIBE_PATH = dictationPlugin.route("transcribe");

export default defineFacet((host) => {
	const engine = new Engine(pluginFile("engine-child.ts"));
	serveModelHost(host);

	host.serve(
		Dictation,
		() => ({
			prepare: async (_args, ctx) => {
				const files = await filesInUse(ctx);
				if (files === undefined) return { refused: "noModel" };
				try {
					engine.warm(files);
					return { refused: "" };
				} catch (error) {
					return { refused: refusalOf(error) };
				}
			},
			address: async (_args, ctx) => {
				const { principal } = ctx;
				if (principal?.kind !== "person" || principal.signIn === undefined)
					throw forbidden("dictation: a recording needs a sign-in", { message: messages.message("noSignIn") });
				const signIns = await ctx.get(SignIns, {});
				return signIns.urlToken({ signIn: principal.signIn, path: TRANSCRIBE_PATH }, ctx);
			},
		}),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("dictation: only a person dictates")),
		},
	);

	thingServer(host, DictationSettings, {
		implement: ({ self }) => {
			const models = self.get(ModelHost, {});
			return {
				folder: () => models.folder,
				model: () => models.model,
				download: () => models.download,
				setFolder: (args, ctx) => models.setFolder(args, ctx),
				startDownload: (args, ctx) => models.startDownload(args, ctx),
				cancelDownload: (args, ctx) => models.cancelDownload(args, ctx),
			};
		},
	});

	const capture = pluginFile("capture.worklet.js");
	contribute(host, dictationPlugin.id("capture"), (self) => {
		self.contribute(Http, {
			routes: {
				// Public, as the browser asks for it without a sign-in: the same few lines for everyone, nothing private.
				[`GET ${CAPTURE_PATH}`]: { public: true, handler: () => script(capture) },
			},
			// The page's CSP allows scripts from Pi's own build only; this adds this one address.
			scripts: [CAPTURE_PATH],
		});
	});

	let open = 0;
	contribute(host, dictationPlugin.id("transcriber"), (self) => {
		self.contribute(Http, {
			routes: {
				[`POST ${TRANSCRIBE_PATH}`]: {
					handler: async (request, ctx) => {
						if (ctx.principal?.kind !== "person") return { kind: "error", status: 403 };
						// Before the body is read: waiting recordings are what fills the memory.
						if (open >= MAX_OPEN) return refusal("busy");
						open++;
						try {
							return await transcribed(engine, request, ctx);
						} finally {
							open--;
						}
					},
				},
			},
		});
		self.onLive(async (ctx) => {
			try {
				await untilAborted(ctx);
			} finally {
				engine.stop();
			}
		});
	});
});

async function script(file: string): Promise<HttpResponse> {
	const bytes = await readFile(file);
	return {
		kind: "bytes",
		mime: "text/javascript; charset=utf-8",
		size: bytes.length,
		read: async (offset, length) => bytes.subarray(offset, offset + length),
	};
}

async function transcribed(engine: Engine, request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const chunks: Uint8Array[] = [];
	// Past the limit it throws, which answers 413.
	for await (const chunk of request.body(MAX_BYTES)) chunks.push(chunk);
	const pcm = Buffer.concat(chunks);
	if (pcm.length === 0 || pcm.length % SAMPLE_BYTES !== 0) return { kind: "error", status: 400 };
	const files = await filesInUse(ctx);
	if (files === undefined) return refusal("noModel");
	try {
		return { kind: "json", value: { text: await engine.transcribe(files, pcm, ctx.abortSignal) } };
	} catch (error) {
		if (ctx.abortSignal?.aborted === true) throw error;
		reportError("dictation: a recording was not transcribed", error, BACKGROUND_CONTEXT);
		return refusal(refusalOf(error));
	}
}

async function filesInUse(ctx: Ctx): Promise<ModelFiles | undefined> {
	const model = await (await ctx.get(ModelHost, {})).look({}, ctx);
	return model.kind === "found" ? modelIn(model.folder) : undefined;
}

function refusal(why: Refusal): HttpResponse {
	return { kind: "json", status: STATUS[why], value: { refused: why } };
}

function refusalOf(error: unknown): Refusal {
	return error instanceof EngineFailure ? error.why : "failed";
}
