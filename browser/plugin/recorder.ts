// Records what the pane shows to a video, on the person's own device: the pictures the live view draws anyway, so the
// server does nothing for it. The video is saved as a file there and goes nowhere else.

const TYPES = ["video/webm;codecs=vp9", "video/webm", "video/mp4"];
const LONGEST_MS = 5 * 60_000;

/** What this browser records to, if it can. */
export function videoType(): string | undefined {
	if (typeof MediaRecorder === "undefined") return undefined;
	return TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

export class Recorder {
	readonly #canvas = document.createElement("canvas");
	readonly #recorder: MediaRecorder;
	readonly #parts: Blob[] = [];
	readonly #timer: ReturnType<typeof setTimeout>;

	/** Starts at `source`'s size, which the video keeps; `ended` is told once it was saved. */
	constructor(source: HTMLCanvasElement, type: string, ended: () => void) {
		this.#canvas.width = source.width;
		this.#canvas.height = source.height;
		this.draw(source);
		this.#recorder = new MediaRecorder(this.#canvas.captureStream(10), {
			mimeType: type,
			videoBitsPerSecond: 2_500_000,
		});
		this.#recorder.ondataavailable = ({ data }) => this.#parts.push(data);
		this.#recorder.onstop = () => {
			save(new Blob(this.#parts, { type }), type.startsWith("video/mp4") ? "mp4" : "webm");
			ended();
		};
		this.#recorder.start(1_000);
		this.#timer = setTimeout(() => this.stop(), LONGEST_MS);
	}

	/** Takes in what the view shows now, fitted in where the page's size changed. */
	draw(source: HTMLCanvasElement): void {
		const to = this.#canvas.getContext("2d");
		if (to === null) return;
		const { width, height } = this.#canvas;
		const scale = Math.min(width / source.width, height / source.height);
		const [w, h] = [source.width * scale, source.height * scale];
		to.clearRect(0, 0, width, height);
		to.drawImage(source, (width - w) / 2, (height - h) / 2, w, h);
	}

	stop(): void {
		clearTimeout(this.#timer);
		if (this.#recorder.state === "inactive") return;
		// The last moment counts also where nothing moved since.
		this.#recorder.requestData();
		this.#recorder.stop();
	}
}

function save(video: Blob, extension: string): void {
	const url = URL.createObjectURL(video);
	const link = document.createElement("a");
	link.href = url;
	link.download = `browser-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.${extension}`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
