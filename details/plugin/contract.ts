// The plugin's own remote object: how a repository's branch stands to its remote one, which Pi's review (`Vcs`) doesn't
// say. The page and the server facet share it; no other plugin's API.
import { int, method, nul, obj, Server, SessionId, type Static, union } from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { detailsPlugin } from "./plugin.ts";

/** Commits the branch has that its upstream lacks, and the other way round; `null`: no upstream, or no right to know. */
export const Tracking = union([obj({ ahead: int({ min: 0 }), behind: int({ min: 0 }) }), nul()]);
export type Tracking = Static<typeof Tracking>;

/** Read anew at each call, for a person present in the session who may use the machine. */
export const BranchTracking = detailsPlugin.remote("branch-tracking", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { read: method(obj({ at: LocationInput }), Tracking) },
});
