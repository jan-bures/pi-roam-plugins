// The browser itself, with a real Chromium and a site of its own: what agents can do, what is refused, and that
// nothing is left running.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { checkAddress } from "../plugin/address.ts";
import { addressOf } from "../plugin/address-text.ts";
import { act } from "../plugin/agent-acts.ts";
import { BrowserHost, type HostOptions } from "../plugin/host.ts";
import type { Answer, Ask } from "../plugin/own.ts";
import type { Watcher } from "../plugin/session-browser.ts";
import type { BrowserState } from "../plugin/wire.ts";
import { type Site, site } from "./site.ts";

const executable = process.env.PI_BROWSER_TEST_BIN;
const NO_SYSTEMD = existsSync(`/run/user/${process.getuid?.()}/systemd/private`) ? false : "no systemd user manager";
/** What Chrome's own start script and Chromium add for themselves. */
const CHROME_SETS = [
	"CHROME_WRAPPER",
	"CHROME_VERSION_EXTRA",
	"GNOME_DISABLE_CRASH_DIALOG",
	"PWD",
	"OLDPWD",
	"SHLVL",
	"_",
	"LD_LIBRARY_PATH",
	"XDG_DATA_DIRS",
];
let shop: Site;
/** Stands for Pi's own server. */
let pi: Site;
let home: string;
let host: BrowserHost;

before(async () => {
	shop = await site();
	pi = await site();
	home = await mkdtemp(join(tmpdir(), "pi-browser-"));
});
after(async () => {
	await shop.close();
	await pi.close();
	await rm(home, { recursive: true, force: true });
});
afterEach(async () => {
	const pid = host?.pid;
	await host?.stop();
	if (pid !== undefined) assert.deepEqual(await groupOf(pid), [], "no process is left");
});

function start(options: Partial<HostOptions> = {}): void {
	host = new BrowserHost({
		home,
		executable: () => executable,
		pi: () => ({ port: pi.port, hosts: new Set(["pi.example.test"]) }),
		holdMs: 400,
		holdWaitMs: 100,
		...options,
	});
}

const ask = (wanted: Ask, session = "s1"): Promise<Answer> => act(host, session, wanted, undefined);
const page = async (): Promise<string> => (await ask({ do: "snapshot" })).page ?? "";
const refOf = (text: string, what: string): string => {
	const ref = new RegExp(`${what}[^\\n]*?\\[ref=(e\\d+)\\]`).exec(text)?.[1];
	assert.ok(ref, `${what} in\n${text}`);
	return ref;
};

it("reads a page, masks its secrets, and acts on it", async () => {
	start();
	const opened = await ask({ do: "open", url: `localhost:${shop.port}` });
	assert.deepEqual([opened.title, opened.url, opened.problem], ["Shop", `${shop.url}/`, undefined]);
	const text = await page();
	assert.match(text, /textbox "Name" \[ref=e\d+\]: Ada/);
	assert.match(text, /textbox "Password"[^\n]*: ••••••/);
	assert.doesNotMatch(text, /secret|•{7}/, "neither a password nor its length");
	assert.match(text, /button "Inside" \[ref=/, "a frame of another site");

	await ask({ do: "type", ref: refOf(text, 'textbox "Name"'), text: "Grace" });
	await ask({ do: "select", ref: refOf(text, 'combobox "Size"'), options: ["Large"] });
	await ask({ do: "click", ref: refOf(text, 'button "Order"') });
	await ask({ do: "click", ref: refOf(text, 'button "Inside"') });
	const then = await page();
	assert.match(then, /Ordered Grace, l/);
	assert.match(then, /Pressed inside/);

	await ask({ do: "press", key: "End" });
	await ask({ do: "scroll", dy: 500 });
	assert.equal((await ask({ do: "wait", text: "Ordered Grace", timeout: 2 })).met, true);
	assert.equal((await ask({ do: "wait", text: "Not there", timeout: 0.3 })).met, false);
	assert.equal(
		(await ask({ do: "evaluate", expression: "await Promise.resolve({ y: scrollY > 100 })" })).page,
		'{"y":true}',
	);
	await assert.rejects(ask({ do: "evaluate", expression: "nope()" }), /nope is not defined/);
	const log = (await ask({ do: "console" })).page ?? "";
	assert.match(log, /\[log\] shop ready/);
	assert.match(log, /\[network\] 404 .*missing\.js/);
	const { image } = await ask({ do: "screenshot" });
	assert.equal(Buffer.from(image!.data, "base64").subarray(0, 2).toString("hex"), "ffd8");

	const second = await ask({ do: "click", ref: refOf(then, 'link "Second page"') });
	assert.equal(second.url, `${shop.url}/second`);
	await assert.rejects(ask({ do: "click", ref: refOf(text, 'button "Order"') }), /take a new snapshot/);
	assert.equal((await ask({ do: "navigate", go: "back" })).url, `${shop.url}/`);
});

it("opens web pages only, and never Pi's own address or a metadata service", async () => {
	start();
	for (const url of [
		"file:///etc/passwd",
		"chrome://version",
		"javascript:alert(1)",
		"data:text/html,x",
		"view-source:http://a.b",
		"ftp://a.b",
	])
		await assert.rejects(ask({ do: "open", url }), /only http and https/, url);
	await ask({ do: "open", url: shop.url });
	for (const url of [
		`localhost:${pi.port}`,
		`127.0.0.1:${pi.port}`,
		`http://[::1]:${pi.port}`,
		`http://[::ffff:127.0.0.1]:${pi.port}`,
		`http://0.0.0.0:${pi.port}`,
		`http://x.localhost:${pi.port}`,
		`http://2130706433:${pi.port}`,
		"https://pi.example.test/x",
	])
		await assert.rejects(ask({ do: "navigate", url }), /Pi's own address/, url);
	for (const url of ["http://169.254.169.254/latest", "http://[fe80::1]/", "http://[::ffff:169.254.169.254]/"])
		await assert.rejects(ask({ do: "navigate", url }), /metadata/, url);

	// What a page does by itself meets the same wall: redirects, links, scripts, sockets, new windows.
	for (const to of [`http://localhost:${pi.port}/`, "http://169.254.169.254/", "https://pi.example.test/"]) {
		const sent = await ask({ do: "navigate", url: `${shop.url}/to?${encodeURIComponent(to)}` });
		assert.match(sent.problem ?? "", /blocked/, to);
	}
	await ask({ do: "navigate", url: shop.url });
	const tried = await ask({
		do: "evaluate",
		expression: `await (async () => {
			const got = [];
			await fetch("http://localhost:${pi.port}/fetched", { mode: "no-cors" }).then((r) => got.push(r.type), () => got.push("failed"));
			await new Promise((done) => { const s = new WebSocket("ws://localhost:${pi.port}/socket"); s.onclose = done; });
			window.open("http://localhost:${pi.port}/opened");
			return got;
		})()`,
	});
	assert.ok(tried.page !== undefined);
	await ask({ do: "wait", timeout: 1 });
	const redirected = await ask({ do: "evaluate", expression: 'location.href = "file:///etc/passwd"; 1' }).catch(
		() => undefined,
	);
	assert.doesNotMatch(redirected?.url ?? "", /^file/);
	assert.deepEqual(pi.seen, [], "nothing reached Pi's address");
});

it("leaves a blob page, takes no download, and answers dialogs", async () => {
	start();
	await ask({ do: "open", url: `${shop.url}/blob` });
	await ask({ do: "click", ref: refOf(await page(), 'button "Go"') });
	const left = await ask({ do: "wait", timeout: 1 });
	assert.doesNotMatch(left.url ?? "", /^blob/);
	const files = () =>
		readdir(home, { recursive: true }).then((all) =>
			all.filter((name) => /download|crdownload|secret-report/i.test(name)),
		);
	const known = await files();
	await ask({ do: "navigate", url: `${shop.url}/file` });
	assert.ok(shop.seen.includes("/file"), "the file was asked for");
	await pause(1_000);
	assert.deepEqual(await files(), known, "no file was kept");
	for (const folder of [process.cwd(), tmpdir(), join(homedir(), "Downloads")])
		assert.equal(existsSync(join(folder, "secret-report.bin")), false, folder);
	await ask({ do: "navigate", url: `${shop.url}/dialog` });
	const asked = await ask({ do: "click", ref: refOf(await page(), 'button "Ask"') });
	assert.match((await ask({ do: "console" })).page ?? "", /confirm dialog, answered with Cancel: Sure\?/);
	assert.equal(asked.title === "false" || (await ask({ do: "wait", timeout: 0.2 })).title === "false", true);
});

it("makes a popup a tab, at most five of them, and shows the next when one closes", async () => {
	start();
	await ask({ do: "open", url: shop.url });
	await ask({ do: "click", ref: refOf(await page(), 'link "New window"') });
	const [first, popup] = (await ask({ do: "wait", timeout: 2, url: "/popup" })).tabs;
	assert.deepEqual([first?.shown, popup?.shown, popup?.url], [false, true, `${shop.url}/popup`]);
	const closed = await ask({ do: "close" });
	assert.deepEqual(
		closed.tabs.map(({ tab, shown }) => [tab, shown]),
		[["t1", true]],
	);

	await ask({ do: "navigate", url: `${shop.url}/many` });
	await ask({ do: "click", ref: refOf(await page(), 'button "Open many"') });
	await ask({ do: "wait", timeout: 1 });
	assert.ok((await ask({ do: "wait", timeout: 1 })).tabs.length <= 5);
	while ((await ask({ do: "wait", timeout: 0 })).tabs.length < 5) await ask({ do: "open" });
	await assert.rejects(ask({ do: "open", url: shop.url }), /5 tabs are open/);
	assert.deepEqual((await ask({ do: "close", all: true })).tabs, []);
	assert.equal(host.pid, undefined, "the last browser closed stops Chromium");
});

it("keeps sessions apart, and caps how many have a browser", async () => {
	start();
	await ask({ do: "open", url: shop.url }, "s1");
	await ask({ do: "evaluate", expression: 'document.cookie = "who=one"; localStorage.who = "one"' }, "s1");
	await ask({ do: "open", url: shop.url }, "s2");
	const two = await ask({ do: "evaluate", expression: "document.cookie + (localStorage.who ?? '')" }, "s2");
	assert.equal(two.page, "");
	await ask({ do: "open" }, "s3");
	await assert.rejects(ask({ do: "open" }, "s4"), /3 sessions/);
	host.find("s2")!.usedAt = 0;
	await ask({ do: "open" }, "s4");
	assert.equal(host.find("s2"), undefined, "the one unused longest made room");
});

it("lets a person go first", async () => {
	start();
	await ask({ do: "open", url: shop.url });
	const browser = host.find("s1")!;
	browser.personActs();
	await assert.rejects(ask({ do: "evaluate", expression: "1" }), /a person is using this browser/);
	assert.match(await page(), /Coffee order/, "looking is not held");
	await pause(500);
	await ask({ do: "evaluate", expression: "1" });
	browser.control(true);
	await pause(500);
	await assert.rejects(ask({ do: "press", key: "a" }), /a person is using this browser/);
	browser.control(false);
	await ask({ do: "press", key: "a" });
});

it("sends pictures only while a window shows it, no faster than ten a second, and only when drawn", async () => {
	start();
	await ask({ do: "open", url: `${shop.url}/moving` });
	const watcher = new Window();
	const stop = host.watch("s1", watcher);
	await pause(500);
	assert.equal(watcher.frames, 0, "not on screen: no picture");
	watcher.visible = true;
	host.find("s1")!.watch();
	await pause(2_000);
	assert.ok(watcher.frames > 5 && watcher.frames <= 22, `${watcher.frames} in two seconds`);
	watcher.ready = false;
	await pause(300);
	const before = watcher.frames;
	await pause(600);
	assert.ok(watcher.frames <= before + 1, "none while the last is not drawn");
	watcher.ready = true;
	host.find("s1")!.drawn();
	await pause(500);
	assert.ok(watcher.frames > before + 1, "goes on once it is");
	stop();
});

it("shows the whole page during and after a picture of a part of it", async () => {
	start();
	await ask({ do: "open", url: `${shop.url}/still` });
	const watcher = new Window();
	const stop = host.watch("s1", watcher);
	watcher.visible = true;
	host.find("s1")!.watch();
	await until(() => watcher.pictures.length > 0);
	await pause(500);
	const ref = refOf(await page(), 'button "Small"');
	const before = watcher.pictures.length;
	const part = sizeOf(Buffer.from((await ask({ do: "screenshot", ref })).image!.data, "base64"));
	assert.ok(part.width < 300 && part.height < 100, "the agent got the part alone");
	await ask({ do: "screenshot" });
	await until(() => watcher.pictures.length > before);
	await pause(700);
	assert.deepEqual([...new Set(watcher.pictures.map((jpeg) => Object.values(sizeOf(jpeg)).join("x")))], ["1280x800"]);
	stop();
});

it("closes an unused browser, but not one that is watched", async () => {
	start({ idleMs: 400, sweepMs: 100 });
	await ask({ do: "open", url: shop.url });
	const watcher = new Window();
	const stop = host.watch("s1", watcher);
	watcher.visible = true;
	await pause(900);
	assert.ok(host.find("s1"), "watched: kept");
	watcher.visible = false;
	await until(() => host.find("s1") === undefined && host.pid === undefined);
	assert.deepEqual([watcher.last?.live, watcher.last?.problem], [false, "ended"]);
	stop();
});

it("starts again after Chromium died, and a crashed page after a reload", async () => {
	start();
	await ask({ do: "open", url: shop.url });
	const watcher = new Window();
	const stop = host.watch("s1", watcher);
	const tab = host.find("s1")!.active!;
	void tab.go("chrome://crash").catch(() => {});
	await until(() => tab.crashed);
	await until(() => watcher.last?.problem === "crashed");
	await assert.rejects(ask({ do: "snapshot" }), /crashed/);
	assert.equal((await ask({ do: "navigate", go: "reload" })).title, "Shop");
	const pid = host.pid!;
	process.kill(pid, "SIGKILL");
	await until(() => host.pid === undefined);
	assert.equal(watcher.last?.problem, "ended");
	await assert.rejects(ask({ do: "snapshot" }), /open one first/);
	assert.equal((await ask({ do: "open", url: shop.url })).title, "Shop");
	assert.notEqual(host.pid, pid);
	await until(async () => (await groupOf(pid)).length === 0);
	stop();
});

it("runs apart from the server's memory limits, with an environment of its own", { skip: NO_SYSTEMD }, async () => {
	start();
	await ask({ do: "open", url: shop.url });
	const pid = host.pid!;
	const [own, its] = await Promise.all([cgroupOf(process.pid), cgroupOf(pid)]);
	assert.match(its, /\.scope$/);
	assert.ok(its !== own && !its.startsWith(`${own}/`), `${its} beside ${own}`);
	assert.equal(await readFile(`/sys/fs/cgroup${its}/memory.max`, "utf8"), `${2_560 * 2 ** 20}\n`);
	assert.equal(await readFile(`/sys/fs/cgroup${its}/memory.oom.group`, "utf8"), "0\n");
	const names = (await readFile(`/proc/${pid}/environ`, "utf8")).split("\0").map((line) => line.split("=")[0]);
	const known = ["", "PATH", "HOME", "LANG", "TMPDIR", ...CHROME_SETS];
	assert.deepEqual(
		names.filter((name) => !known.includes(name!)),
		[],
	);
	for (const name of ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]) assert.ok(!names.includes(name), name);
	await host.stop();
	await until(() => !existsSync(`/sys/fs/cgroup${its}`));
});

it("crashes the tab of a page that takes too much memory, and nothing else", { skip: NO_SYSTEMD }, async () => {
	// The limit is this run's own cgroup's: the machine never gives more than this.
	start({ memoryMib: 700 });
	await ask({ do: "open", url: shop.url });
	const pid = host.pid!;
	const { tab } = await host.tab("s1");
	void tab.go(`${shop.url}/hungry`).catch(() => {});
	await until(() => tab.crashed, 40);
	const events = await readFile(`/sys/fs/cgroup${await cgroupOf(pid)}/memory.events`, "utf8");
	assert.match(events, /oom_kill [1-9]/, "ended by its limit");
	assert.equal(host.pid, pid, "Chromium goes on");
	assert.match((await ask({ do: "snapshot", tab: "t1" })).page ?? "", /Coffee order/);
});

it("starts without systemd, and where systemd refuses", async () => {
	const { XDG_RUNTIME_DIR } = process.env;
	const other = await mkdtemp(join(tmpdir(), "pi-browser-run-"));
	try {
		for (const prepare of [
			async () => {},
			// Looks like a user manager, and answers nothing.
			async () => {
				await mkdir(join(other, "systemd"));
				await writeFile(join(other, "systemd", "private"), "");
			},
		]) {
			await prepare();
			process.env.XDG_RUNTIME_DIR = other;
			const bus = process.env.DBUS_SESSION_BUS_ADDRESS;
			delete process.env.DBUS_SESSION_BUS_ADDRESS;
			try {
				start();
				assert.equal((await ask({ do: "open", url: shop.url })).title, "Shop");
				assert.equal(await cgroupOf(host.pid!), await cgroupOf(process.pid));
				await host.stop();
			} finally {
				if (bus !== undefined) process.env.DBUS_SESSION_BUS_ADDRESS = bus;
			}
		}
	} finally {
		if (XDG_RUNTIME_DIR === undefined) delete process.env.XDG_RUNTIME_DIR;
		else process.env.XDG_RUNTIME_DIR = XDG_RUNTIME_DIR;
		await rm(other, { recursive: true, force: true });
	}
});

it("leaves nothing behind when the server is killed", async () => {
	start();
	const child = spawn(process.execPath, [fileURLToPath(new URL("killed.ts", import.meta.url)), home, shop.url], {
		stdio: ["ignore", "pipe", "inherit"],
		env: process.env,
	});
	const pid = Number(await new Promise((resolve) => child.stdout.once("data", resolve)));
	assert.ok((await groupOf(pid)).length > 2);
	child.kill("SIGKILL");
	await until(async () => (await groupOf(pid)).length === 0);
	// The dead run's profile goes at the next start.
	await ask({ do: "open", url: shop.url });
	assert.equal((await readdir(join(home, ".local/state/pi-roam-browser"))).length, 1);
});

it("reads what a person types as an address", async () => {
	assert.equal(addressOf("localhost:3000/a"), "http://localhost:3000/a");
	assert.equal(addressOf("example.com:8443"), "https://example.com:8443/");
	assert.equal(addressOf("192.168.1.5"), "http://192.168.1.5/");
	for (const bad of ["", "two words", "file:///x", "about:config", "chrome://gpu"])
		assert.equal(addressOf(bad), undefined, bad);
	const none = { port: undefined, hosts: new Set<string>() };
	for (const bad of ["64:ff9b::a9fe:a9fe", "::169.254.169.254", "fd00:ec2::254"])
		assert.equal((await checkAddress(bad, 80, none)).ok, false, bad);
	assert.equal((await checkAddress("127.0.0.1", 80, none)).ok, true);
});

class Window implements Watcher {
	readonly acts = true;
	ready = true;
	visible = false;
	frames = 0;
	last: BrowserState | undefined;
	state(state: BrowserState): void {
		this.last = state;
	}
	readonly pictures: Buffer[] = [];
	frame(jpeg: Buffer): void {
		this.frames++;
		this.pictures.push(jpeg);
	}
}

/** A JPEG's size, from its frame header. */
function sizeOf(jpeg: Buffer): { width: number; height: number } {
	for (let at = 2; at < jpeg.length; at += 2 + jpeg.readUInt16BE(at + 2)) {
		const marker = jpeg[at + 1]!;
		if (marker >= 0xc0 && marker <= 0xc2)
			return { width: jpeg.readUInt16BE(at + 7), height: jpeg.readUInt16BE(at + 5) };
	}
	return assert.fail("no JPEG");
}

function pause(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cgroupOf(pid: number): Promise<string> {
	return (await readFile(`/proc/${pid}/cgroup`, "utf8")).trim().split("::")[1]!;
}

async function until(done: () => boolean | Promise<boolean>, seconds = 10): Promise<void> {
	for (let left = seconds * 10; left > 0; left--) {
		if (await done()) return;
		await pause(100);
	}
	assert.fail("it did not happen in time");
}

/** The living processes of group `pid`. */
async function groupOf(pid: number): Promise<string[]> {
	const listed = await new Promise<string>((resolve) => {
		const ps = spawn("ps", ["-eo", "pgid=,pid=,stat="], { stdio: ["ignore", "pipe", "ignore"] });
		let all = "";
		ps.stdout.on("data", (text) => {
			all += text;
		});
		ps.once("close", () => resolve(all));
	});
	return listed.split("\n").filter((line) => {
		const [group, , stat] = line.trim().split(/\s+/);
		return group === String(pid) && stat?.startsWith("Z") !== true;
	});
}
