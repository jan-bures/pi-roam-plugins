// Fake providers: answers shaped as the real ones are, behind a fetch that lets nothing leave this machine.
export const CLAUDE_TOKEN = "sk-ant-oat01-MARKER-claude-7f3a9c";
export const ACCOUNT = "acct-MARKER-51d2";
export const CODEX_TOKEN = [
	Buffer.from('{"alg":"none"}').toString("base64url"),
	Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: ACCOUNT } })).toString(
		"base64url",
	),
	"MARKER-signature",
].join(".");
export const GO_KEY = "go-MARKER-key-99aa";
export const SECRETS = [CLAUDE_TOKEN, CODEX_TOKEN, ACCOUNT, GO_KEY, "MARKER"];

const HOUR = 60 * 60 * 1000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

export function claudeAnswer(session = 41, week = 88.4) {
	return {
		five_hour: { utilization: session, resets_at: iso(2 * HOUR + 5 * 60_000) },
		seven_day: { utilization: week, resets_at: iso(75 * HOUR) },
		extra_usage: null,
		limits: [
			{
				kind: "weekly_scoped",
				percent: 97,
				resets_at: iso(75 * HOUR),
				scope: { model: { display_name: "Opus" } },
			},
			{ kind: "something_new", percent: 12 },
		],
	};
}

export function codexAnswer() {
	return {
		plan_type: "plus",
		rate_limit: {
			primary_window: { used_percent: 12, limit_window_seconds: 18_000, reset_after_seconds: 3600 },
			secondary_window: {
				used_percent: 50,
				limit_window_seconds: 604_800,
				reset_at: Math.floor((Date.now() + 50 * HOUR) / 1000),
			},
		},
	};
}

export function goAnswer() {
	return {
		usage: {
			rolling: { percent: 3, resetsAt: iso(HOUR) },
			weekly: { percent: 20, resetsAt: iso(60 * HOUR) },
			monthly: { percent: 35, resetsAt: iso(300 * HOUR) },
		},
	};
}

export type Asked = { readonly url: string; readonly headers: Headers; readonly redirect: string | undefined };

/** Replaces `fetch` until `restore`: `answers` by address (a value is a 200's JSON), loopback let through. */
export function fakeProviders(answers: Record<string, unknown>) {
	const real = globalThis.fetch;
	const asked: Asked[] = [];
	globalThis.fetch = async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		if (["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)) return real(input, init);
		if (!Object.hasOwn(answers, url)) throw new TypeError(`a test asked for ${url}`);
		asked.push({ url, headers: new Headers(init?.headers), redirect: init?.redirect });
		const answer = answers[url];
		if (answer instanceof Error) throw answer;
		return answer instanceof Response ? answer : Response.json(answer);
	};
	return {
		asked,
		answers,
		restore: () => {
			globalThis.fetch = real;
		},
	};
}

export const CLAUDE_URL = "https://api.anthropic.com/api/oauth/usage";
export const CODEX_URL = "https://chatgpt.com/backend-api/wham/usage";
export const GO_URL = "https://opencode.ai/zen/go/v1/usage";
