// The functions this plugin runs inside pages, as source text, in a world of their own: the page's scripts can't
// replace what they call. `this` is the element.

/** Whether a field's value is a secret: a password, also while a "show" button made it plain text, or a code. */
export const IS_SECRET = `function () {
	const kinds = (this.getAttribute("autocomplete") || "").toLowerCase();
	if (this.type === "password" || /password|one-time-code|cc-(number|csc)/.test(kinds)) return true;
	if (/passw(or)?d|passphrase/i.test((this.name || "") + " " + (this.id || ""))) return true;
	const dots = getComputedStyle(this).getPropertyValue("-webkit-text-security");
	return dots !== "" && dots !== "none";
}`;

/** What a person picked: a selector that finds it, its text and its box. */
export const DESCRIBE = `function () {
	const element = this.nodeType === 1 ? this : this.parentElement;
	const one = (selector) => { try { return element.ownerDocument.querySelectorAll(selector).length === 1; } catch { return false; } };
	const steps = [];
	for (let at = element; at && at.nodeType === 1; at = at.parentElement) {
		if (at.id && one("#" + CSS.escape(at.id))) { steps.unshift("#" + CSS.escape(at.id)); break; }
		const test = at.getAttribute("data-testid");
		if (test && one("[data-testid=" + JSON.stringify(test) + "]")) { steps.unshift("[data-testid=" + JSON.stringify(test) + "]"); break; }
		let step = CSS.escape(at.localName);
		const same = at.parentElement ? [...at.parentElement.children].filter((each) => each.localName === at.localName) : [];
		if (same.length > 1) step += ":nth-of-type(" + (same.indexOf(at) + 1) + ")";
		steps.unshift(step);
		if (one(steps.join(" > "))) break;
	}
	const box = element.getBoundingClientRect();
	const label = element.getAttribute("aria-label") || element.getAttribute("alt") || element.getAttribute("placeholder") || "";
	return {
		selector: steps.join(" > ").slice(0, 500),
		tag: element.localName.slice(0, 60),
		text: (element.innerText || label).replace(/\\s+/g, " ").trim().slice(0, 500),
		box: { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) },
	};
}`;

/** Selects what a field holds, so text typed next replaces it. */
export const SELECT_ALL = `function () {
	this.focus();
	if (typeof this.select === "function") this.select();
	else getSelection().selectAllChildren(this);
}`;

/** A drop-down's options; \`null\` for any other element. */
export const OPTIONS = `function () {
	const list = this.localName === "option" ? this.closest("select") : this;
	if (!list || list.localName !== "select" || list.disabled) return null;
	return [...list.options].slice(0, 300).map((option) => ({ label: option.label.slice(0, 200), chosen: option.selected, off: option.disabled }));
}`;

/** Chooses options of a drop-down by index, value or label, as a person's choice; the labels chosen. */
export const CHOOSE = `function (wanted) {
	const list = this.localName === "option" ? this.closest("select") : this;
	if (!list || list.localName !== "select") return null;
	const all = [...list.options];
	const found = wanted.map((want) => typeof want === "number" ? all[want] : all.find((o) => o.value === want) || all.find((o) => o.label.trim() === want.trim()));
	if (found.some((option) => !option || option.disabled)) return null;
	if (list.multiple) for (const option of all) option.selected = found.includes(option);
	else list.selectedIndex = all.indexOf(found[0]);
	list.dispatchEvent(new Event("input", { bubbles: true }));
	list.dispatchEvent(new Event("change", { bubbles: true }));
	return found.map((option) => option.label);
}`;
