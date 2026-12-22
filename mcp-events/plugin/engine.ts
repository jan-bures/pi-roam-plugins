import {
	type Context,
	type FacetHost,
	type PiRoamPrincipal,
	sleep,
	untilAborted,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { McpError, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { allowed, type Root } from "./access.ts";
import type { Subscription } from "./contract.ts";
import { message, requestId, reserve } from "./delivery.ts";
import { eventsPlugin } from "./plugin.ts";
import { connect } from "./sources.ts";
import { active, add, type Book, duplicate, type Row, Saved, Store } from "./store.ts";
import { type Frame, stream } from "./wire.ts";

export function serveEngine(host: FacetHost<PiRoamPrincipal>) {
	host.serve(Store, (_, self) => {
		const doc = self.document(Saved);
		const runtime = self.registry(ServerRuntime);
		const running = new Map<string, AbortController>();
		const find = (id: string) => doc.value.rows.find((r) => r.sub.id === id);
		const update = async (id: string, ctx: Context, fn: (row: Row, book: Book) => void) => {
			await doc.change((book) => {
				const row = book.rows.find((r) => r.sub.id === id);
				if (!row || !active(row.sub)) return;
				fn(row, book);
				book.revision++;
			}, ctx);
		};
		async function follow(sub: Subscription, ctx: Context, signal: AbortSignal) {
			const { id, session, server } = sub;
			const root = <T>(fn: (r: Root) => Promise<T>) => runtime.value.host.root(fn, ctx);
			const authorized = () => root((r) => allowed(session, server, r));
			const status = (state: Subscription["status"], note: string) =>
				update(id, ctx, (row) => {
					row.sub.status = state;
					row.sub.note = note;
				});
			async function receive(frame: Frame) {
				signal.throwIfAborted();
				const now = find(id);
				if (!now || !active(now.sub)) throw Error("Stopped");
				if ((frame.cursor?.length ?? 0) > 8192) throw Error("Invalid event position");
				if (frame.kind === "position") {
					if (!(await authorized())) {
						await status("paused", "Source access lost.");
						return;
					}
					if (now.cursor === frame.cursor && !frame.truncated && now.sub.status === "listening") return;
					await update(id, ctx, (row) => {
						row.cursor = frame.cursor;
						row.sub.gap ||= frame.truncated;
						row.sub.status = "listening";
						row.sub.note = "";
					});
					return;
				}
				const key = requestId(id, frame.eventId);
				if (now.seen.includes(key)) {
					await update(id, ctx, (row) => {
						row.cursor = frame.cursor;
					});
					return;
				}
				if (!(await authorized())) {
					await status("paused", "Source access lost.");
					return;
				}
				await update(id, ctx, (row, book) => {
					const wakes = reserve(book.wakes, session, key, Date.now());
					if (!wakes) {
						row.sub.status = "paused";
						row.sub.note = "Wake limit reached. Remove and subscribe again later.";
						return;
					}
					book.wakes = wakes;
				});
				const current = find(id);
				if (!current || !active(current.sub)) return;
				await root(async (r) => {
					const control = await r.get(SessionControl, { session });
					signal.throwIfAborted();
					await control.send(
						{
							text: message(current.sub, frame),
							requestId: key,
							author: { kind: "plugin", plugin: eventsPlugin.name, name: "MCP events" },
							whenBusy: "followUp",
						},
						r,
					);
				});
				await update(id, ctx, (row) => {
					row.cursor = frame.cursor;
					row.seen = [...row.seen, key].slice(-64);
					row.sub.delivered++;
					row.sub.lastAt = Date.now();
					row.sub.note = "";
					row.sub.status = row.sub.once ? "done" : "listening";
				});
			}
			let failures = 0;
			while (!signal.aborted) {
				const start = Date.now();
				try {
					if (!(await authorized())) {
						await status("paused", "Source access lost.");
						return;
					}
					await root(async (r) => {
						const client = await connect(server, r);
						try {
							const row = find(id);
							if (!row || !active(row.sub)) return;
							await stream(
								client,
								{ name: sub.name, arguments: sub.arguments, cursor: row.cursor },
								signal,
								receive,
							);
						} finally {
							await client.close();
						}
					});
				} catch (error) {
					// A misspelt event or invalid filter will never recover by retrying verbatim.
					if (error instanceof McpError && (error.code === -32602 || error.code === -32601)) {
						await status("paused", "Server refused the stream. Check the event and filters and subscribe again.");
						return;
					}
					// Do not expose server responses, which may contain secrets.
				}
				if (signal.aborted) return;
				failures = Date.now() - start > 60000 ? 1 : failures + 1;
				await update(id, ctx, (row) => {
					if (row.cursor === null && row.sub.status === "listening") row.sub.gap = true;
					row.sub.status = "retrying";
					row.sub.note = "Stream interrupted. Check sign-in, event name and filters.";
				});
				await sleep(Math.min(60000, 1000 * 2 ** Math.min(6, failures - 1)), ctx);
			}
		}
		self.onLive(async (ctx) => {
			// A process restart ends every stream, even ones that were healthy at the last checkpoint.
			await doc.change((book) => {
				for (const { sub, cursor } of book.rows)
					if (active(sub)) {
						if (cursor === null && sub.status !== "connecting") sub.gap = true;
						sub.status = "connecting";
					}
				book.revision++;
			}, ctx);
			const reconcile = () => {
				for (const [id, controller] of running) {
					const row = find(id);
					if (!row || !active(row.sub)) controller.abort();
				}
				for (const { sub } of doc.value.rows) {
					if (!active(sub) || running.has(sub.id)) continue;
					const controller = new AbortController();
					running.set(sub.id, controller);
					const context = withAbortSignal(controller.signal, ctx);
					void follow(sub, context, controller.signal)
						.catch(() => {
							if (!controller.signal.aborted) console.warn("MCP events: restarting a listener");
						})
						.finally(() => running.delete(sub.id));
				}
			};
			const changes = await doc.watch(ctx);
			changes.start(async () => reconcile());
			reconcile();
			const timer = setInterval(reconcile, 5000);
			try {
				await untilAborted(ctx);
			} finally {
				clearInterval(timer);
				for (const controller of running.values()) controller.abort();
				await changes.stop();
			}
		});
		return {
			revision: self.derive([doc], ([book]) => book.revision),
			list: async () => doc.value.rows.map((row) => row.sub),
			add: async (sub, ctx) => {
				await doc.change((book) => {
					if (!duplicate(book, sub)) add(book, sub);
				}, ctx);
				const result = find(sub.id)?.sub ?? duplicate(doc.value, sub);
				if (!result) throw Error("Subscription removed");
				return result;
			},
			remove: async ({ session, id }, ctx) => {
				await doc.change((book) => {
					book.rows = book.rows.filter(
						({ sub }) => (session !== null && session !== sub.session) || (id !== null && id !== sub.id),
					);
					book.revision++;
				}, ctx);
				return {};
			},
		};
	});
}
