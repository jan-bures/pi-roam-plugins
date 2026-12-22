// The setting, kept once for the Pi.

import { allow, constant, defineFacet, deny, method, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { After, CompactionLimit, CompactionSettings, DEFAULT_AFTER } from "./contract.ts";
import { compactionPlugin } from "./plugin.ts";

const Kept = compactionPlugin.document("kept", {
	schema: obj({ after: After }),
	version: 1,
	initial: () => ({ after: DEFAULT_AFTER }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

const Store = compactionPlugin.local("store", {
	version: 1,
	params: {},
	members: { after: After, setAfter: method(obj({ after: After })) },
});

export default defineFacet((host) => {
	host.serve(Store, (_params, self) => {
		const kept = self.document(Kept);
		return {
			after: self.derive([kept], ([{ after }]) => after),
			setAfter: async ({ after }, ctx) => {
				await kept.change((draft) => {
					draft.after = after;
				}, ctx);
				return null;
			},
		};
	});
	thingServer(host, CompactionSettings, {
		implement: ({ self }) => {
			const store = self.get(Store, {});
			return { after: () => store.after, setAfter: (args, ctx) => store.setAfter(args, ctx) };
		},
	});
	host.serve(CompactionLimit, (_params, _principal, _admitted, self) => ({ after: self.get(Store, {}).after }), {
		admit: (_params, principal) =>
			constant(principal.kind === "worker" ? allow({}) : deny("compaction: for the sessions' workers")),
	});
});
