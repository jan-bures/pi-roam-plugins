// A call in this page: the microphone and the voice over WebRTC, straight between the browser and OpenAI, and the
// service's events beside them. One at a time; it goes on while the person looks at other pages of this Pi.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { Refusal, Said } from "./contract.ts";
import { ONLY_ENDING, THEN_END } from "./prompt.ts";
import { closes, pieces, type Turn } from "./words.ts";

/** Why there is no call, or no longer: `messages` has a sentence for each. */
export type Ending =
	| Refusal
	| "insecure"
	| "unsupported"
	| "denied"
	| "noMicrophone"
	| "inUse"
	| "lost"
	| "idle"
	| "ended";

/** Work the voice passes on: its id at the service, the words, and the turns since the last one. */
export type Request = {
	readonly id: string;
	readonly text: string;
	readonly since: readonly Turn[];
	readonly first: boolean;
};

export type CallState = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly connected: boolean;
	readonly seconds: number;
	readonly muted: boolean;
	/** The words being said, or the last ones. */
	readonly line: Turn | undefined;
	/** Requests not handed to the agent yet, oldest first. */
	readonly requests: readonly Request[];
};

export type Shown = { readonly call: CallState | undefined; readonly ending: Ending | undefined };

type Dial = (offer: string, before: readonly Said[]) => Promise<{ readonly answer: string; readonly refused: string }>;

const QUIET_MS = 5 * 60_000;
/** From the voice's last words to the hang-up: what is said is heard a moment later. */
const GOODBYE_MS = 1_500;
/** How long the voice has for the agent's last answer, when the agent ends the call. */
const AGENT_MS = 20_000;
const GATHER_MS = 2_000;
/** How long a connection may be broken before the call counts as lost: a phone changes networks. */
const BROKEN_MS = 12_000;

export class Calls {
	#shown: Shown = { call: undefined, ending: undefined };
	readonly #listeners = new Set<() => void>();
	#line: Line | undefined;

	readonly read = (): Shown => this.#shown;
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** Calls from a press, which the browser wants before it plays sound. */
	async start(
		at: Pick<CallState, "session" | "conversation">,
		before: () => Promise<readonly Said[]>,
		dial: Dial,
	): Promise<void> {
		if (this.#line !== undefined) return;
		const line = new Line({
			change: (change) => {
				if (this.#line === line && this.#shown.call !== undefined)
					this.#show({ call: { ...this.#shown.call, ...change(this.#shown.call) }, ending: undefined });
			},
			ended: (why) => this.#end(line, why),
		});
		this.#line = line;
		this.#show({
			call: { ...at, connected: false, seconds: 0, muted: false, line: undefined, requests: [] },
			ending: undefined,
		});
		await line.open(before, dial);
	}

	hangUp(): void {
		if (this.#line !== undefined) this.#end(this.#line, undefined);
	}

	/** The agent ends the call: at once, or once the voice told its last answer (`told`), at the latest after a while. */
	leave(told: boolean): void {
		if (!told) {
			this.hangUp();
			return;
		}
		this.#line?.tell(THEN_END, { speak: true });
		this.#line?.leave(AGENT_MS);
	}

	mute(muted: boolean): void {
		this.#line?.mute(muted);
	}

	/** The agent has the oldest request. */
	handed(id: string): void {
		const { call } = this.#shown;
		if (call !== undefined)
			this.#show({ call: { ...call, requests: call.requests.filter((one) => one.id !== id) }, ending: undefined });
	}

	/** Tells the voice something: to say (`speak`), or only to know. */
	tell(text: string, how: { readonly speak: boolean; readonly about?: string | undefined }): void {
		this.#line?.tell(text, how);
	}

	/** The agent works, so silence is waiting and not the end of the talk. */
	stirred(): void {
		this.#line?.stirred();
	}

	forget(): void {
		this.#show({ ...this.#shown, ending: undefined });
	}

	#end(line: Line, why: Ending | undefined): void {
		line.close();
		if (this.#line !== line) return;
		this.#line = undefined;
		this.#show({ call: undefined, ending: why });
	}

	#show(shown: Shown): void {
		this.#shown = shown;
		for (const listener of this.#listeners) listener();
	}
}

export const calls = new Calls();

type Told = {
	readonly change: (change: (now: CallState) => Partial<CallState>) => void;
	/** `undefined`: as the person wanted. */
	readonly ended: (why: Ending | undefined) => void;
};

/** One call's connection. */
class Line {
	readonly #told: Told;
	readonly #audio = new Audio();
	#peer: RTCPeerConnection | undefined;
	#events: RTCDataChannel | undefined;
	#microphone: MediaStream | undefined;
	#closed = false;
	#heard = Date.now();
	#clock: ReturnType<typeof setInterval> | undefined;
	#broken: ReturnType<typeof setTimeout> | undefined;
	#leaving: ReturnType<typeof setTimeout> | undefined;
	#turn: string | undefined;
	#since: Turn[] = [];
	#first = true;
	/** The turns whose words went to the agent as a request. */
	readonly #passed = new Set<string>();
	/** What each turn asked. */
	readonly #asked = new Map<string, string>();

	constructor(told: Told) {
		this.#told = told;
	}

	async open(before: () => Promise<readonly Said[]>, dial: Dial): Promise<void> {
		if (!window.isSecureContext) return this.#fail("insecure");
		if (typeof RTCPeerConnection === "undefined" || navigator.mediaDevices === undefined)
			return this.#fail("unsupported");
		try {
			this.#microphone = await navigator.mediaDevices.getUserMedia({
				// Without these the voice hears itself from the speakers, and interrupts itself.
				audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
			});
		} catch (error) {
			const name = error instanceof DOMException ? error.name : "";
			return this.#fail(name === "NotAllowedError" ? "denied" : name === "NotFoundError" ? "noMicrophone" : "inUse");
		}
		// Hung up while the browser asked for the microphone.
		if (this.#closed) return stop(this.#microphone);
		try {
			const peer = new RTCPeerConnection();
			this.#peer = peer;
			for (const track of this.#microphone.getTracks()) {
				peer.addTrack(track, this.#microphone);
				track.addEventListener("ended", () => this.#fail("inUse"));
			}
			peer.addEventListener("track", ({ streams }) => {
				this.#audio.srcObject = streams[0] ?? null;
				this.#audio.play().catch(() => {});
			});
			peer.addEventListener("connectionstatechange", () => this.#connection(peer.connectionState));
			const events = peer.createDataChannel("oai-events");
			this.#events = events;
			events.addEventListener("message", ({ data }) => this.#event(data));
			events.addEventListener("close", () => this.#fail("ended"));
			await peer.setLocalDescription(await peer.createOffer());
			const [said] = await Promise.all([before().catch(() => []), gathered(peer)]);
			const { answer, refused } = await dial(peer.localDescription?.sdp ?? "", said);
			if (this.#closed) return;
			if (refused !== "") return this.#fail(refused as Refusal);
			await peer.setRemoteDescription({ type: "answer", sdp: answer });
		} catch {
			this.#fail("unreachable");
		}
	}

	mute(muted: boolean): void {
		for (const track of this.#microphone?.getAudioTracks() ?? []) track.enabled = !muted;
		this.#told.change(() => ({ muted }));
	}

	stirred(): void {
		this.#heard = Date.now();
	}

	tell(text: string, { speak, about }: { readonly speak: boolean; readonly about?: string | undefined }): void {
		this.stirred();
		for (const piece of pieces(text))
			this.#send({
				...(about === undefined
					? { type: "session.context.append" }
					: { type: "delegation.context.append", delegation_item_id: about }),
				channel: speak ? "speakable" : "commentary",
				content: [{ type: "input_text", text: piece }],
			});
	}

	/** Hangs up in `after`, unless the person talks on. */
	leave(after = GOODBYE_MS): void {
		clearTimeout(this.#leaving);
		this.#leaving = setTimeout(() => {
			if (!this.#closed) this.#told.ended(undefined);
		}, after);
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		clearInterval(this.#clock);
		clearTimeout(this.#broken);
		clearTimeout(this.#leaving);
		this.#send({ type: "session.close" });
		if (this.#microphone !== undefined) stop(this.#microphone);
		this.#audio.srcObject = null;
		const peer = this.#peer;
		// A moment for the goodbye to leave: the service then stops counting at once.
		setTimeout(() => peer?.close(), 250);
	}

	#fail(why: Ending): void {
		if (!this.#closed) this.#told.ended(why);
	}

	#send(event: object): void {
		if (this.#events?.readyState === "open") this.#events.send(JSON.stringify(event));
	}

	#connection(state: RTCPeerConnectionState): void {
		clearTimeout(this.#broken);
		if (state === "failed") this.#fail("lost");
		else if (state === "disconnected") this.#broken = setTimeout(() => this.#fail("lost"), BROKEN_MS);
	}

	#event(data: unknown): void {
		const event = parsed(data);
		if (event === undefined || this.#closed) return;
		switch (event.type) {
			case "session.started": {
				const from = Date.now();
				this.stirred();
				this.#told.change(() => ({ connected: true }));
				this.#clock = setInterval(() => {
					this.#told.change(() => ({ seconds: Math.floor((Date.now() - from) / 1000) }));
					if (Date.now() - this.#heard > QUIET_MS) this.#fail("idle");
				}, 1000);
				return;
			}
			case "turn.created":
				// Whoever talks on stays.
				if (event.turn?.role === "user") clearTimeout(this.#leaving);
				this.#turn = event.turn?.id;
				this.#say(event.turn?.role, () => event.turn?.transcript ?? "");
				return;
			case "input_transcript.added":
			case "output_transcript.added":
				this.stirred();
				return;
			case "turn.delta":
				// Both may speak at once: the bar shows who began last.
				if (event.turn_id !== this.#turn) return;
				this.#told.change(({ line }) =>
					line === undefined ? {} : { line: { ...line, text: line.text + (event.delta ?? "") } },
				);
				return;
			case "turn.done": {
				const { id, role, transcript } = event.turn ?? {};
				const text = transcript?.trim() ?? "";
				if (text === "" || (role !== "user" && role !== "assistant")) return;
				if (role === "assistant" && closes(text)) this.leave();
				if (id === undefined || !this.#passed.delete(id)) this.#since.push({ role, text });
				this.#since = this.#since.slice(-12);
				if (id === this.#turn) this.#say(role, () => text);
				return;
			}
			case "delegation.created":
				this.#requested(event.item);
				return;
		}
	}

	#say(role: string | undefined, text: () => string): void {
		if (role !== "user" && role !== "assistant") return;
		this.stirred();
		this.#told.change(() => ({ line: { role, text: text() } }));
	}

	#requested(item: ServiceEvent["item"]): void {
		if (item?.id === undefined || item.target !== "client") return;
		const { id } = item;
		const text = (item.content ?? []).map((part) => part.text ?? "").join("");
		if (text.trim() === "") return;
		const turn = item.user_bidi_turn_id;
		if (turn !== undefined) {
			// The service at times hands over the same words again, under a new id.
			if (this.#asked.get(turn) === text.trim()) return;
			this.#asked.set(turn, text.trim());
			this.#passed.add(turn);
		}
		this.tell(ONLY_ENDING, { speak: false, about: id });
		// Its own turn may have ended before.
		const since = this.#since.filter((turn) => turn.role !== "user" || turn.text !== text.trim());
		const request: Request = { id, text: text.trim(), since, first: this.#first };
		this.#since = [];
		this.#first = false;
		this.#told.change(({ requests }) => ({ requests: [...requests, request] }));
	}
}

/** What this reads of the service's events; every field may be missing. */
type ServiceEvent = {
	readonly type?: string;
	readonly delta?: string;
	readonly turn_id?: string;
	readonly turn?: { readonly id?: string; readonly role?: string; readonly transcript?: string };
	readonly item?: {
		readonly id?: string;
		readonly target?: string;
		readonly user_bidi_turn_id?: string;
		readonly content?: readonly { readonly text?: string }[];
	};
};

function parsed(data: unknown): ServiceEvent | undefined {
	if (typeof data !== "string") return undefined;
	try {
		const event: unknown = JSON.parse(data);
		return typeof event === "object" && event !== null ? event : undefined;
	} catch {
		return undefined;
	}
}

/** The offer goes out whole: the service takes no later additions. */
function gathered(peer: RTCPeerConnection): Promise<void> {
	return new Promise((done) => {
		const look = () => {
			if (peer.iceGatheringState === "complete") done();
		};
		peer.addEventListener("icegatheringstatechange", look);
		setTimeout(done, GATHER_MS);
		look();
	});
}

function stop(stream: MediaStream): void {
	for (const track of stream.getTracks()) track.stop();
}
