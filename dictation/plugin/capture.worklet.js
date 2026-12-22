// Runs on the browser's audio thread: hands the microphone's sound to the page in blocks of 50 ms, and what is left of
// one when asked for it (`flush`). Plain JavaScript, as the page loads this file by its address.

const BLOCK = 800;

class Capture extends AudioWorkletProcessor {
	#block = new Float32Array(BLOCK);
	#filled = 0;

	constructor() {
		super();
		this.port.onmessage = () => {
			this.port.postMessage(this.#block.slice(0, this.#filled));
			this.#filled = 0;
			this.port.postMessage("flushed");
		};
	}

	process([input]) {
		// No channel while the source gives nothing.
		for (const sample of input[0] ?? []) {
			this.#block[this.#filled++] = sample;
			if (this.#filled < BLOCK) continue;
			this.port.postMessage(this.#block);
			this.#filled = 0;
		}
		return true;
	}
}

registerProcessor("dictation-capture", Capture);
