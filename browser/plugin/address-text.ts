// Addresses as text, for the page and the server alike.

/** The address in a URL a person or an agent gave, `undefined` when it is none the browser opens. */
export function addressOf(text: string): string | undefined {
	const typed = text.trim();
	if (typed === "about:blank") return typed;
	if (typed === "" || /\s/.test(typed)) return undefined;
	const scheme = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(typed);
	const host = typed.split(/[/:?#]/, 1)[0]!;
	const local = /^(localhost|.*\.localhost|\[.*|\d+\.\d+\.\d+\.\d+)$/i.test(host);
	const url = URL.parse(scheme ? typed : `${local ? "http" : "https"}://${typed}`);
	return url !== null && isWeb(url.href) ? url.href : undefined;
}

export function isWeb(url: string): boolean {
	return /^https?:\/\//i.test(url);
}
