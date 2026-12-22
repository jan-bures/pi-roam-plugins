// The clock schedules read in a test server: `globalThis[Symbol.for("schedules-test-clock")]`, in the test's process.
import { defineFacet, type EpochMs } from "@earendil-works/pi-roam/v1";
import { Clocks } from "../../plugin/contract.server.ts";

const KEY = Symbol.for("schedules-test-clock");

export default defineFacet((_host, self) => {
	self.contribute(Clocks, {
		now: () => (globalThis as unknown as Record<symbol, EpochMs>)[KEY]!,
		tickMs: 50,
		startMs: 200,
	});
});
