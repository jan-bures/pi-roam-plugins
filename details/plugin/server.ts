// The server side: `BranchTracking`, for people present in the session. What the caller may do on the machine is read
// at each call; reading alone answers `null`, as the repository may reach outside the folders they may see.
import { type Admission, allow, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, placedFolder, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { BranchTracking } from "./contract.ts";
import { trackingOf } from "./tracking.ts";

export default defineFacet((host) => {
	host.serve(
		BranchTracking,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const machines = self.registry(MachineConnections);
			return {
				read: async ({ at: { machine, folder } }, ctx) => {
					const reach = await placeReachNow(things, { workspace: session, machine }, caller, ctx);
					if (reach.kind !== "use") return null;
					const on = await reachMachine(things, machines.value, session, machine, ctx);
					if (on === undefined) return null;
					const placed = await placedFolder(on.env, folder, ctx);
					return placed.ok ? trackingOf(on.env, placed.value, ctx) : null;
				},
			};
		},
		{
			admit: ({ session }, principal, self) => {
				const caller = callerOfPrincipal(principal);
				return self.derive([givesTo(self, session, caller)], ([given]) =>
					caller.kind === "person" && Object.hasOwn(given, session) ? PRESENT : NOT_HERE,
				);
			},
		},
	);
});

const PRESENT: Admission<Record<string, never>> = allow({});
const NOT_HERE: Admission<never> = deny("details: only people present in this session");
