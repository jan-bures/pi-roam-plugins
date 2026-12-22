// A page as text for an agent: its accessibility tree, a line per element, with a ref (`e12`) on what can be acted on.
// Secrets' values are masked. Everything in it but the refs and roles is the page's own words.

import { IS_SECRET } from "./in-page.ts";
import type { Cdp } from "./pipe.ts";

/** One document of a page: the DevTools session it answers on, and its frame. */
export type Frame = { readonly session: string; readonly frame: string };

/** An element: its document and its number there. */
export type NodeAt = Frame & { readonly node: number };

export type SnapshotSource = {
	readonly send: (method: string, params: object, session: string) => Promise<Cdp>;
	/** The frame an iframe element shows. */
	readonly frameIn: (at: NodeAt) => Promise<Frame | undefined>;
	readonly refOf: (at: NodeAt) => string;
	/** Runs an in-page function on a node. */
	readonly call: (at: NodeAt, source: string) => Promise<Cdp>;
};

const ACTED_ON = new Set(
	(
		"button link textbox searchbox combobox listbox checkbox radio switch slider spinbutton tab menuitem " +
		"menuitemcheckbox menuitemradio option treeitem DateTime Date Time ColorWell PopUpButton"
	).split(" "),
);
const SILENT = new Set(["generic", "none", "presentation", "InlineTextBox", "MenuListPopup", "LineBreak", "Section"]);
const FIELDS = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);
const MASK = "••••••";
const FRAMES_DEEP = 4;

export async function snapshot(
	source: SnapshotSource,
	root: Frame,
	max: number,
): Promise<{ text: string; cut: boolean }> {
	const lines: string[] = [];
	let size = 0;
	const put = (depth: number, line: string) => {
		size += line.length + depth * 2 + 1;
		if (size <= max) lines.push("  ".repeat(depth) + line);
	};
	const document = async (frame: Frame, depth: number, nested: number): Promise<void> => {
		const { nodes } = await source.send("Accessibility.getFullAXTree", { frameId: frame.frame }, frame.session);
		const byId = new Map<string, Cdp>(nodes.map((node: Cdp) => [node.nodeId, node]));
		const walk = async (node: Cdp, at: number, parentName: string): Promise<void> => {
			if (size > max) return;
			const role = String(node.role?.value ?? "");
			const name = clean(node.name?.value);
			const here = { ...frame, node: node.backendDOMNodeId as number };
			let next = at;
			let said = parentName;
			let inside = true;
			if (!node.ignored && role === "StaticText") {
				if (name !== "" && !parentName.includes(name)) put(at, `text: ${name}`);
				return;
			}
			if (!node.ignored && !SILENT.has(role)) {
				const props = new Map<string, Cdp>((node.properties ?? []).map((p: Cdp) => [p.name, p.value?.value]));
				const acted = ACTED_ON.has(role) || (props.get("focusable") === true && role !== "RootWebArea");
				let line = `- ${role}`;
				if (name !== "") line += ` ${JSON.stringify(name)}`;
				if (acted && here.node !== undefined) line += ` [ref=${source.refOf(here)}]`;
				for (const state of ["checked", "selected", "expanded", "disabled", "required", "focused", "level"]) {
					const value = props.get(state);
					if (value !== undefined && value !== false && value !== "false")
						line += ` [${state}${stateValue(value)}]`;
				}
				if (role === "link" && typeof props.get("url") === "string") line += ` → ${clean(props.get("url"), 200)}`;
				const value = clean(node.value?.value);
				if (FIELDS.has(role)) {
					// Not told whether it is a secret: masked.
					const secret = (await source.call(here, IS_SECRET).catch(() => true)) !== false;
					// A field with a value is one line: its text would repeat below it.
					inside = !secret && (role === "combobox" || value === "");
					if (value !== "") line += `: ${secret ? MASK : value}`;
				} else if (value !== "" && value !== name) line += `: ${value}`;
				put(at, line);
				next = at + 1;
				said = name;
				if (role === "Iframe") {
					const child = nested < FRAMES_DEEP ? await source.frameIn(here).catch(() => undefined) : undefined;
					if (child !== undefined) await document(child, next, nested + 1).catch(() => {});
					return;
				}
			}
			if (inside)
				for (const id of node.childIds ?? []) {
					const child = byId.get(id);
					if (child !== undefined) await walk(child, next, said);
				}
		};
		const top = nodes.find((node: Cdp) => node.parentId === undefined);
		if (top !== undefined) await walk(top, depth, "");
	};
	await document(root, 0, 0);
	return { text: lines.join("\n"), cut: size > max };
}

function stateValue(value: Cdp): string {
	return value === true || value === "true" ? "" : `=${clean(value, 40)}`;
}

function clean(value: unknown, max = 1_000): string {
	const text = value === undefined || value === null ? "" : String(value).replace(/\s+/g, " ").trim();
	return text.length > max ? `${text.slice(0, max)}…` : text;
}
