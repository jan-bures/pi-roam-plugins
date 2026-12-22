// Which addresses the browser may open. Names are resolved here and the connection is made to what they resolved to, so
// a name can't pass the check as one address and connect as another.

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";

export type Resolved = { readonly address: string; readonly family: 4 | 6 };

export type Checked =
	| { readonly ok: true; readonly addresses: readonly Resolved[] }
	| { readonly ok: false; readonly why: "pi" | "metadata" | "unknown" };

/** What is Pi's own: the port it listens on here, and the names it answers to elsewhere. */
export type PiAddress = { readonly port: number | undefined; readonly hosts: ReadonlySet<string> };

/** Link-local addresses and the clouds' metadata services outside them (AWS over IPv6, Alibaba, Azure, Oracle). */
const metadata = new BlockList();
metadata.addSubnet("169.254.0.0", 16, "ipv4");
metadata.addSubnet("fe80::", 10, "ipv6");
metadata.addAddress("fd00:ec2::254", "ipv6");
metadata.addAddress("100.100.100.200", "ipv4");
metadata.addAddress("168.63.129.16", "ipv4");
metadata.addAddress("192.0.0.192", "ipv4");

export async function checkAddress(host: string, port: number, pi: PiAddress): Promise<Checked> {
	const name = host
		.toLowerCase()
		.replace(/^\[|\]$/g, "")
		.replace(/\.$/, "");
	if (pi.hosts.has(name)) return { ok: false, why: "pi" };
	const addresses = await resolve(name);
	if (addresses.length === 0) return { ok: false, why: "unknown" };
	for (const each of addresses) {
		const { address, family } = plain(each);
		if (metadata.check(address, family === 6 ? "ipv6" : "ipv4")) return { ok: false, why: "metadata" };
		if (port === pi.port && isHere(address)) return { ok: false, why: "pi" };
	}
	return { ok: true, addresses };
}

async function resolve(name: string): Promise<readonly Resolved[]> {
	const family = isIP(name);
	if (family !== 0) return [{ address: name, family: family as 4 | 6 }];
	if (name === "localhost" || name.endsWith(".localhost"))
		return [
			{ address: "127.0.0.1", family: 4 },
			{ address: "::1", family: 6 },
		];
	try {
		return (await lookup(name, { all: true })) as Resolved[];
	} catch {
		return [];
	}
}

/** `each` with an IPv4 address written inside an IPv6 one (mapped, compatible, NAT64) as that IPv4 address. */
function plain(each: Resolved): Resolved {
	if (each.family === 4) return each;
	// The URL parser writes any spelling of an IPv6 address one way.
	const written = URL.parse(`http://[${each.address.split("%")[0]}]/`)?.hostname.slice(1, -1) ?? each.address;
	const inside = /^(?:::ffff:|64:ff9b::|::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(written);
	if (inside === null) return { address: written, family: 6 };
	const [high, low] = [Number.parseInt(inside[1]!, 16), Number.parseInt(inside[2]!, 16)];
	return { address: `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`, family: 4 };
}

function isHere(address: string): boolean {
	if (address === "::1" || address === "::" || address.startsWith("127.") || address.startsWith("0.")) return true;
	return Object.values(networkInterfaces()).some((all) =>
		all?.some((own) => (URL.parse(`http://[${own.address}]/`)?.hostname.slice(1, -1) ?? own.address) === address),
	);
}
