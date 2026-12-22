// A small site to test the browser on.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type Site = {
	readonly port: number;
	readonly url: string;
	readonly seen: string[];
	readonly shown: () => Shown;
	close(): Promise<void>;
};

/** What the shop's page shows, as it tells its server: values, and centres as shares of the page. */
export type Shown = {
	readonly said: string;
	readonly name: string;
	readonly size: string;
	readonly at: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
};

export async function site(): Promise<Site> {
	const seen: string[] = [];
	let shown: Shown = { said: "", name: "", size: "", at: {} };
	const server: Server = createServer((req, res) => {
		const { port } = server.address() as AddressInfo;
		const path = req.url ?? "/";
		if (path.startsWith("/shown?")) {
			shown = JSON.parse(decodeURIComponent(path.slice(7)));
			res.writeHead(204).end();
			return;
		}
		seen.push(path);
		const to = /^\/to\?(.*)$/.exec(path)?.[1];
		if (to !== undefined) {
			res.writeHead(302, { location: decodeURIComponent(to) }).end();
			return;
		}
		if (path === "/file") {
			res.writeHead(200, {
				"content-type": "application/octet-stream",
				"content-disposition": "attachment; filename=secret-report.bin",
			}).end("x");
			return;
		}
		if (path === "/missing.js") {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, { "content-type": "text/html" }).end(
			PAGES[path]?.(port) ?? `<title>${path}</title><h1>${path}</h1>`,
		);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		port,
		url: `http://localhost:${port}`,
		seen,
		shown: () => shown,
		close: () => {
			server.closeAllConnections();
			return new Promise((resolve) => server.close(() => resolve()));
		},
	};
}

const STYLE = `<style>body{font:16px sans-serif;margin:24px;max-width:640px}label{display:block;margin:12px 0}
input,select,button{font:inherit;padding:8px}</style><meta name="viewport" content="width=device-width">`;

const PAGES: Record<string, (port: number) => string> = {
	"/": (port) => `<!doctype html><title>Shop</title>${STYLE}<h1>Coffee order</h1>
<form onsubmit="event.preventDefault();document.getElementById('said').textContent='Ordered '+name1.value+', '+size.value">
<label>Name <input id="name1" value="Ada"></label>
<label>Password <input type="password" value="hunter2-secret"></label>
<label>Shown password <input type="text" autocomplete="current-password" value="plain-secret"></label>
<label>Size <select id="size"><option value="s">Small<option value="l">Large</select></label>
<button data-testid="order">Order</button></form><p id="said">Nothing ordered</p>
<a href="/second">Second page</a> <a href="/popup" target="_blank">New window</a>
<script>console.log("shop ready",{n:1});fetch("/missing.js");
const at=(e)=>{const r=e.getBoundingClientRect();return{x:(r.x+r.width/2)/innerWidth,y:(r.y+r.height/2)/innerHeight}};
setInterval(()=>fetch("/shown?"+encodeURIComponent(JSON.stringify({said:said.textContent,name:name1.value,size:size.value,
at:{title:at(document.querySelector("h1")),order:at(document.querySelector("[data-testid]")),name:at(name1),size:at(size)}}))),200)</script>
<iframe src="http://127.0.0.1:${port}/inner" width="300" height="120"></iframe><div style="height:3000px"></div>`,
	"/still": () => `<title>Still</title>${STYLE}<h1>Nothing moves</h1><button>Small</button>`,
	// Takes memory a piece at a time, 1,200 MB at most.
	"/hungry": () =>
		`<title>Hungry</title><script>const held=[];const more=()=>{if(held.length>=60)return;const part=new Uint8Array(20<<20);for(let i=0;i<part.length;i+=1024)part[i]=Math.random()*255;held.push(part);setTimeout(more,5)};setTimeout(more,300)</script>`,
	"/inner": () => `<title>Inner</title><button onclick="this.textContent='Pressed inside'">Inside</button>`,
	"/dialog": () => `<title>Dialog</title><button onclick="document.title=String(confirm('Sure?'))">Ask</button>`,
	"/many": () =>
		`<title>Many</title><button onclick="for(let i=0;i<9;i++)window.open('/popup?'+i,'w'+i)">Open many</button>`,
	"/moving": () =>
		`<title>Moving</title><h1 id="n">0</h1><script>setInterval(()=>n.textContent=Date.now(),10)</script>`,
	"/blob": () =>
		`<title>Blob</title><button onclick="location=URL.createObjectURL(new Blob(['<h1>blobbed</h1>'],{type:'text/html'}))">Go</button>`,
};
