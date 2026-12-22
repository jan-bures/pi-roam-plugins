// What is said on a call, and what of it the agent gets.
//
// When the person pauses in a sentence, or the voice is told something meanwhile, the service hands over only the
// sentence's last piece as the request, though it heard all of it (seen on real calls). So a request waits for its
// turn to end, a second or so, and takes the turn's whole words.

import type { Turn } from "./words.ts";

/** How long a request waits for its turn's next words before it goes with what was heard so far. */
const WAIT_MS = 2500;
/** Up to so many words from the voice are a "Mm-hmm": what the person says next goes on from before it. */
const NOD_WORDS = 2;

type Heard = { text: string; done: boolean /** What the agent has of it. */; sent: string };
type Asked = { readonly id: string; readonly turn: string; readonly words: string };
type Passed = { readonly id: string; readonly text: string; readonly since: readonly Turn[] };

export class Hearing {
	readonly #pass: (request: Passed) => void;
	readonly #turns = new Map<string, Heard>();
	#since: (Turn & { readonly id: string | undefined })[] = [];
	#waiting: Asked[] = [];
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(pass: (request: Passed) => void) {
		this.#pass = pass;
	}

	/** Words of a turn: its first ones, or more of them. */
	heard(id: string, more: string): void {
		const turn = this.#of(id);
		if (turn.done) return;
		turn.text += more;
		if (this.#waiting.length > 0) this.#wait();
	}

	/** A turn ended: `text` is all of it. */
	ended(id: string | undefined, role: Turn["role"], text: string): void {
		if (id === undefined) {
			this.#keep({ id, role, text: tidy(text) });
			return;
		}
		const turn = this.#of(id);
		turn.text = text;
		turn.done = true;
		const asked = this.#waiting.filter((one) => one.turn === id);
		this.#waiting = this.#waiting.filter((one) => one.turn !== id);
		for (const one of asked) this.#send(one);
		if (turn.sent === "" || !within(turn.sent, text)) this.#keep({ id, role, text: tidy(text) });
	}

	/** The service hands over a request: `words` are what it took from `turn`. */
	asked(id: string, turn: string | undefined, words: string): void {
		if (turn === undefined) {
			this.#since = this.#since.filter(({ role, text }) => role !== "user" || plain(text) !== plain(words));
			this.#go(id, words, undefined);
			return;
		}
		const asked = { id, turn, words };
		if (this.#of(turn).done) {
			this.#send(asked);
			return;
		}
		this.#waiting.push(asked);
		this.#wait();
	}

	close(): void {
		clearTimeout(this.#timer);
		this.#waiting = [];
	}

	#of(id: string): Heard {
		const known = this.#turns.get(id);
		if (known !== undefined) return known;
		const turn = { text: "", done: false, sent: "" };
		this.#turns.set(id, turn);
		return turn;
	}

	#wait(): void {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => {
			const asked = this.#waiting;
			this.#waiting = [];
			for (const one of asked) this.#send(one);
		}, WAIT_MS);
	}

	#send({ id, turn: from, words }: Asked): void {
		const turn = this.#of(from);
		const whole = within(turn.text, words);
		// The service at times hands over the same words again, under a new id.
		if (turn.sent !== "" && within(turn.sent, words) && (!whole || within(turn.sent, turn.text))) return;
		// Words that are not the turn's own: the agent gets these, and the turn's beside them.
		if (!whole && plain(turn.text) !== "" && !this.#since.some((one) => one.id === from))
			this.#since.push({ id: from, role: "user", text: tidy(turn.text) });
		if (whole) this.#since = this.#since.filter((one) => one.id !== from);
		turn.sent = whole ? turn.text : `${turn.text} ${words}`;
		this.#go(id, whole ? turn.text : words, whole ? from : undefined);
	}

	#go(id: string, words: string, whole: string | undefined): void {
		let text = tidy(words);
		if (whole !== undefined)
			for (;;) {
				const last = this.#since.at(-1);
				const nod = last?.role === "assistant" && last.text.split(/\s+/).length <= NOD_WORDS;
				const before = nod ? this.#since.at(-2) : last;
				if (before?.role !== "user") break;
				text = `${before.text} ${text}`;
				this.#since.splice(nod ? -2 : -1);
			}
		const since = this.#since.map(({ role, text }) => ({ role, text }));
		this.#since = [];
		this.#pass({ id, text, since });
	}

	#keep(turn: Turn & { readonly id: string | undefined }): void {
		if (turn.text !== "") this.#since = [...this.#since, turn].slice(-12);
	}
}

/** The service's transcripts have stray spaces, also before a comma. */
function tidy(text: string): string {
	return text
		.replace(/\s+/g, " ")
		.replace(/ ([,?!;:]|\.(?=\s|$))\s?/g, "$1 ")
		.trim();
}

function plain(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function within(all: string, part: string): boolean {
	return plain(all).includes(plain(part));
}
