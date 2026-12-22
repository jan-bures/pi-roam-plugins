// A server that is killed while its browser runs: prints Chromium's process id and stays.
import { BrowserHost } from "../plugin/host.ts";

const [home, url] = process.argv.slice(2);
const host = new BrowserHost({
	home: home!,
	executable: () => process.env.PI_BROWSER_TEST_BIN,
	pi: () => ({ port: undefined, hosts: new Set() }),
});
const { tab } = await host.tab("s1");
await tab.go(url!);
console.log(host.pid);
setInterval(() => {}, 1_000);
