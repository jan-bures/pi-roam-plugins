// The session's side: Pi's run settings, given anew whenever the setting or the models here change. Pi reads them at
// each step, so a change applies from an agent's next one.

import { contribute, defineFacet, reportError, sleep, untilAborted, withTicks } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings, type RunSettings, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { CompactionLimit } from "./contract.ts";
import { compactionPlugin } from "./plugin.ts";
import { overridesFor } from "./policy.ts";

const AGAIN_MS = 30_000;

export default defineFacet((host) => {
	contribute(host, compactionPlugin.id("run-settings"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const chosen = self.registry(SessionSettings);
		const limit = self.get(CompactionLimit, {});
		const models = self.get(SessionModels, { workspace: session, agents: "own" });
		const settings = self.writable<RunSettings>({});
		self.contribute(HarnessSettings, settings);
		self.onLive(async (ctx) => {
			let wanted = false;
			let running = false;
			const apply = async () => {
				wanted = true;
				if (running) return;
				running = true;
				try {
					while (wanted) {
						wanted = false;
						try {
							const rows = (await withTicks(models, "worker")?.list({}, ctx)) ?? [];
							const sized = rows.flatMap(({ provider, models }) =>
								models.map(({ model, contextWindow }) => ({ provider, model, contextWindow })),
							);
							const modelOverrides = overridesFor(sized, limit.after.value);
							settings.set(Object.keys(modelOverrides).length === 0 ? {} : { compaction: { modelOverrides } });
						} catch (error) {
							if (ctx.abortSignal?.aborted === true) return;
							// Until then Pi's own limits hold, or the last ones given.
							reportError("compaction: the models could not be read; trying again", error, ctx);
							await sleep(AGAIN_MS, ctx);
							wanted = true;
						}
					}
				} finally {
					running = false;
				}
			};
			const watches = await Promise.all([
				limit.after.watch(ctx),
				models.providers.watch(ctx),
				models.complete.watch(ctx),
				// A model picked now may have joined its provider's list since.
				chosen.watch(ctx),
			]);
			for (const watch of watches) watch.start(async () => void apply().catch(() => {}));
			void apply().catch(() => {});
			try {
				await untilAborted(ctx);
			} finally {
				await Promise.all(watches.map((watch) => watch.stop()));
			}
		});
	});
});
