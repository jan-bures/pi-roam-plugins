// The proxy all of the browser's traffic goes through, on a loopback port: page loads, redirects, frames, scripts'
// requests and sockets alike are checked here (`address.ts`), so nothing depends on the browser telling us first.
// Another local program could use the port, but gets only what it could connect to itself.

import { createServer, type IncomingMessage, request, type Server, type ServerResponse } from "node:http";
import { type AddressInfo, connect, type LookupFunction, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import { type Checked, checkAddress, type PiAddress, type Resolved } from "./address.ts";

/** Marks this proxy's own refusals. */
export const BLOCKED_HEADER = "x-pi-browser-blocked";

const HOP = ["proxy-connection", "proxy-authorization"];

export class Guard {
	readonly #server: Server;
	readonly #pi: () => PiAddress;
	readonly #sockets = new Set<Duplex>();
	/** Hosts refused lately, with when: a refused tunnel reaches the page as a plain connection error. */
	readonly #refused = new Map<string, number>();

	private constructor(pi: () => PiAddress) {
		this.#pi = pi;
		this.#server = createServer((req, res) => void this.#request(req, res));
		this.#server.on("connect", (req, socket, head) => void this.#tunnel(req, socket, head));
		this.#server.on("connection", (socket) => this.#hold(socket));
		this.#server.on("clientError", (_error, socket) => socket.destroy());
	}

	static async start(pi: () => PiAddress): Promise<Guard> {
		const guard = new Guard(pi);
		await new Promise<void>((resolve, reject) => {
			guard.#server.once("error", reject);
			guard.#server.listen(0, "127.0.0.1", resolve);
		});
		return guard;
	}

	get port(): number {
		return (this.#server.address() as AddressInfo).port;
	}

	/** Whether a connection to `url`'s host was refused in the last seconds. */
	refused(url: string): boolean {
		const { hostname, port, protocol } = new URL(url);
		const at = this.#refused.get(`${hostname}:${port || (protocol === "https:" ? 443 : 80)}`);
		return at !== undefined && Date.now() - at < 30_000;
	}

	check(host: string, port: number): Promise<Checked> {
		return checkAddress(host, port, this.#pi());
	}

	async stop(): Promise<void> {
		for (const socket of this.#sockets) socket.destroy();
		await new Promise((resolve) => this.#server.close(resolve));
	}

	async #allowed(host: string, port: number): Promise<Checked> {
		const checked = await this.check(host, port);
		if (!checked.ok && checked.why !== "unknown") {
			if (this.#refused.size > 200) this.#refused.clear();
			this.#refused.set(`${host}:${port}`, Date.now());
		}
		return checked;
	}

	async #request(req: IncomingMessage, res: ServerResponse): Promise<void> {
		const url = URL.parse(req.url ?? "");
		if (url?.protocol !== "http:") return refuse(res, 400, "Not a proxied request.");
		const port = Number(url.port || 80);
		const checked = await this.#allowed(url.hostname, port);
		if (!checked.ok)
			return checked.why === "unknown"
				? refuse(res, 502, `${url.hostname} could not be found.`)
				: refuse(res, 403, "Pi's browser doesn't open this address.", checked.why);
		const headers = { ...req.headers };
		for (const name of HOP) delete headers[name];
		const lookup = only(checked.addresses);
		const out = request(
			{
				method: req.method,
				path: `${url.pathname}${url.search}`,
				headers,
				setHost: false,
				createConnection: () => connect({ host: bare(url.hostname), port, lookup, autoSelectFamily: true }),
			},
			(answer) => {
				const given = { ...answer.headers };
				delete given[BLOCKED_HEADER];
				res.writeHead(answer.statusCode ?? 502, given);
				answer.pipe(res);
				answer.on("error", () => res.destroy());
			},
		);
		out.on("error", () => (res.headersSent ? res.destroy() : refuse(res, 502, `${url.host} did not answer.`)));
		res.on("close", () => out.destroy());
		req.pipe(out);
	}

	async #tunnel(req: IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
		client.on("error", () => {});
		const url = URL.parse(`http://${req.url}`);
		const port = Number(/:(\d+)$/.exec(req.url ?? "")?.[1]);
		if (url === null || !(port > 0)) return void client.end("HTTP/1.1 400 Bad Request\r\n\r\n");
		const checked = await this.#allowed(url.hostname, port);
		if (!checked.ok) return void client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
		const far = connect({
			host: bare(url.hostname),
			port,
			lookup: only(checked.addresses),
			autoSelectFamily: true,
		});
		this.#hold(far);
		let open = false;
		far.once("connect", () => {
			open = true;
			client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
			if (head.length > 0) far.write(head);
			far.pipe(client);
			client.pipe(far);
		});
		far.once("error", () => (open ? client.destroy() : client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n")));
		far.once("close", () => client.destroy());
		client.once("close", () => far.destroy());
	}

	#hold(socket: Duplex | Socket): void {
		this.#sockets.add(socket);
		socket.once("close", () => this.#sockets.delete(socket));
	}
}

/** An IPv6 address without a URL's brackets. */
function bare(host: string): string {
	return host.replace(/^\[|\]$/g, "");
}

/** A lookup answering the checked addresses alone: the name is not resolved a second time. */
function only(addresses: readonly Resolved[]): LookupFunction {
	return (_name, options, done) => {
		if (options.all) done(null, [...addresses]);
		else done(null, addresses[0]!.address, addresses[0]!.family);
	};
}

function refuse(res: ServerResponse, status: number, text: string, why?: string): void {
	res.writeHead(status, {
		"content-type": "text/html; charset=utf-8",
		...(why === undefined ? {} : { [BLOCKED_HEADER]: why }),
	});
	const safe = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
	res.end(`<!doctype html><title>Not opened</title><p style="font:16px sans-serif;margin:2em">${safe}</p>`);
}
