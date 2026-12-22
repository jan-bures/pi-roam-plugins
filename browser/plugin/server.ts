// The browser on the server: the running host, the live view's socket for people, and the agents' object.

import {
	type Ctx,
	checkValue,
	contribute,
	defineFacet,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	SessionId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { Http, type HttpRequest, type WebSocketHandle } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { admitPerson, admitWorker, followAccess } from "./access.ts";
import { act } from "./agent-acts.ts";
import { BROWSER_SWITCHES, BrowserToolsKind } from "./contract.ts";
import type { BrowserHost } from "./host.ts";
import { messages } from "./messages.ts";
import { BrowserTools, BrowserView } from "./own.ts";
import { Pane } from "./pane.ts";
import { browserPlugin } from "./plugin.ts";
import { RunningBrowser, runningOr, serveRunning } from "./running.ts";
import { Refused } from "./tab.ts";
import { CLOSE_ACCESS, CLOSE_FORBIDDEN, CLOSE_RESTART, VIEW_PATH, viewPath } from "./wire.ts";

const Switches = browserPlugin.thingValue(BrowserToolsKind, "switches", switchesValue(BROWSER_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, BrowserToolsKind, BROWSER_SWITCHES, Switches);
	serveRunning(host);

	host.serve(
		BrowserView,
		({ session }, _principal, _admitted, self) => {
			const signIns = self.get(SignIns, {});
			return {
				// Read is enough: the socket asks what the person may do, and follows it.
				attach: async (_args, ctx) => {
					const caller = ctx.principal;
					if (caller?.kind !== "person" || caller.signIn === undefined)
						throw forbidden("browser: the live view needs a sign-in", { message: messages.message("noSignIn") });
					return signIns.urlToken({ signIn: caller.signIn, path: viewPath(session) }, ctx);
				},
			};
		},
		{ admit: admitPerson },
	);

	host.serve(
		BrowserTools,
		({ session }, _principal, _admitted, self) => {
			const running = self.registry(RunningBrowser);
			const work = async (ctx: Ctx<PiRoamPrincipal>) => {
				if (!(await agentsHoldWork(session, ctx)))
					throw forbidden("browser: this session's agents may not work on This device, where the browser runs");
			};
			return {
				act: async (ask, ctx) => {
					await work(ctx);
					try {
						return await act(runningOr(running.value), session, ask, ctx.abortSignal);
					} catch (error) {
						if (error instanceof Refused) throw invalid("args", `browser: ${error.message}`);
						throw error;
					}
				},
				picture: async ({ pick }, ctx) => {
					await work(ctx);
					const jpeg = running.value?.find(session)?.pictureOf(pick);
					return jpeg === undefined ? {} : { jpeg };
				},
				may: async (_args, ctx) => ({ may: await agentsHoldWork(session, ctx) }),
			};
		},
		{ admit: admitWorker },
	);

	contribute(host, browserPlugin.id("view-socket"), (self) => {
		const running = self.registry(RunningBrowser);
		self.contribute(Http, {
			sockets: { [`${VIEW_PATH}/:session`]: (socket, request, ctx) => attach(socket, request, running.value, ctx) },
		});
	});
});

/** Shows a session's browser on `socket` as the person it is signed in as, for as long as their access stays the same. */
async function attach(
	socket: WebSocketHandle,
	request: HttpRequest,
	browser: BrowserHost | null,
	ctx: Ctx,
): Promise<void> {
	const { session } = request.params;
	if (session === undefined || checkValue(SessionId, session) !== undefined || ctx.principal?.kind !== "person")
		return socket.close(CLOSE_FORBIDDEN, "forbidden");
	if (browser === null) return socket.close(CLOSE_RESTART, "restart");
	const followed = await followAccess(session as SessionId, ctx);
	if (followed.access === "none" || socket.readyState !== socket.OPEN) {
		followed.stop();
		return socket.close(CLOSE_FORBIDDEN, "forbidden");
	}
	followed.onChange((now) =>
		now === "none" ? socket.close(CLOSE_FORBIDDEN, "forbidden") : socket.close(CLOSE_ACCESS, "access"),
	);
	socket.once("close", () => followed.stop());
	new Pane(socket, browser, session, followed.access === "use");
}
