// The speech model as the server keeps it: the folder a person chose (stored), the model in use, and the download.

import { join } from "node:path";
import {
	BACKGROUND_CONTEXT,
	contribute,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	str,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Download, Model, ModelFolder } from "./contract.ts";
import { DownloadFailure, downloadModel } from "./download.ts";
import { droidFolder, modelIn } from "./model-files.ts";
import { dictationPlugin } from "./plugin.ts";
import { MODEL_ARCHIVE, MODEL_NAME, SPACE_NEEDED, VAD_FILE } from "./release.ts";

const Kept = dictationPlugin.document("model", {
	schema: obj({ folder: str() }),
	version: 1,
	initial: () => ({ folder: "" }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

export const ModelHost = dictationPlugin.local("model-host", {
	version: 1,
	params: {},
	members: {
		folder: str(),
		model: Model,
		download: Download,
		/** Looks for the model again: files come and go without a word to Pi. */
		look: method(obj({}), Model),
		setFolder: method(obj({ folder: ModelFolder })),
		startDownload: method(obj({})),
		cancelDownload: method(obj({})),
	},
});

const MISSING: Model = { kind: "missing" };
const NONE: Download = { kind: "none" };

export function serveModelHost(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ModelHost, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const kept = self.document(Kept);
		const model = self.writable<Model>(MISSING);
		const download = self.writable<Download>(NONE);
		let running: AbortController | undefined;

		const downloads = () => join(runtime.value.cacheDir, "local.dictation");
		const look = async (): Promise<Model> => {
			const found = await foundModel(kept.value.folder, downloads(), runtime.value.home);
			model.set(found);
			return found;
		};
		const run = async (signal: AbortSignal) => {
			let shown = 0;
			try {
				await downloadModel({
					archive: MODEL_ARCHIVE,
					vad: VAD_FILE,
					into: downloads(),
					space: SPACE_NEEDED,
					signal,
					received: (received) => {
						// A step a megabyte: every step goes to every open Settings page.
						if (received - shown < 1_000_000) return;
						shown = received;
						download.set({ kind: "running", received });
					},
					unpacking: () => download.set({ kind: "unpacking" }),
				});
				download.set(NONE);
				await look();
			} catch (error) {
				if (signal.aborted) return download.set(NONE);
				reportError("dictation: the speech model was not downloaded", error, BACKGROUND_CONTEXT);
				download.set({ kind: "failed", why: error instanceof DownloadFailure ? error.why : "unpack" });
			}
		};

		self.onLive(async (ctx) => {
			await look();
			try {
				await untilAborted(ctx);
			} finally {
				running?.abort();
			}
		});
		return {
			folder: self.derive([kept], ([{ folder }]) => folder),
			model: self.derive([model], ([now]) => now),
			download: self.derive([download], ([now]) => now),
			look,
			setFolder: async ({ folder }, ctx) => {
				await kept.change((draft) => {
					draft.folder = folder;
				}, ctx);
				await look();
				return null;
			},
			startDownload: async () => {
				if (running !== undefined) return null;
				const own = new AbortController();
				running = own;
				download.set({ kind: "running", received: 0 });
				void run(own.signal).finally(() => {
					running = undefined;
				});
				return null;
			},
			cancelDownload: async () => {
				running?.abort();
				return null;
			},
		};
	});
	// Held for the plugin's life: a download goes on after Settings closed.
	contribute(host, dictationPlugin.id("keeps-model"), (self) => {
		self.get(ModelHost, {});
	});
}

/** The model in use: a chosen folder is the only one looked at, so a wrong one shows instead of being passed over. */
async function foundModel(chosen: string, downloads: string, home: string): Promise<Model> {
	if (chosen !== "")
		return (await modelIn(chosen)) === undefined ? MISSING : { kind: "found", folder: chosen, from: "chosen" };
	const downloaded = join(downloads, MODEL_NAME);
	if ((await modelIn(downloaded)) !== undefined) return { kind: "found", folder: downloaded, from: "downloaded" };
	const droid = droidFolder(home);
	return (await modelIn(droid)) === undefined ? MISSING : { kind: "found", folder: droid, from: "droid" };
}
