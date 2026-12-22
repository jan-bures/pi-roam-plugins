// The checks both sides share.
import type { SecretAsk } from "./contract.ts";

/** The http(s) page a card may link to; undefined for anything else. */
export function pageUrl(value: string | undefined): URL | undefined {
	if (value === undefined || !URL.canParse(value)) return undefined;
	const url = new URL(value);
	return (url.protocol === "https:" || url.protocol === "http:") && url.host !== "" ? url : undefined;
}

/**
 * The trimmed value of each field answered, or undefined unless `values` answers every required field, at least one,
 * and none that was not asked for.
 */
export function answered(
	ask: Pick<SecretAsk, "fields">,
	values: Readonly<Record<string, string>>,
): ReadonlyMap<string, string> | undefined {
	const names = new Set(ask.fields.map(({ name }) => name));
	if (Object.keys(values).some((name) => !names.has(name))) return undefined;
	const given = new Map<string, string>();
	for (const { name, optional } of ask.fields) {
		const value = Object.hasOwn(values, name) ? values[name]!.trim() : "";
		if (value !== "") given.set(name, value);
		else if (optional !== true) return undefined;
	}
	return given.size === 0 ? undefined : given;
}
