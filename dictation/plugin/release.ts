// The official speech model: what the server downloads and the page shows before it does.

export const MODEL_NAME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
export const VAD_NAME = "silero_vad.onnx";

const RELEASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models";

/** A file of the release, as GitHub lists it. */
export type ReleaseFile = { readonly url: string; readonly bytes: number; readonly sha256: string };

/** The official files, pinned: k2-fsa/sherpa-onnx, release `asr-models`. */
export const MODEL_ARCHIVE: ReleaseFile = {
	url: `${RELEASE}/${MODEL_NAME}.tar.bz2`,
	bytes: 488_251_891,
	sha256: "a2bc508667e1016024d4a335627c1f3d866a0b9e70a2279fed299b18e756e3d1",
};
export const VAD_FILE: ReleaseFile = {
	url: `${RELEASE}/${VAD_NAME}`,
	bytes: 643_854,
	sha256: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
};

/** The archive beside what it unpacks to. */
export const SPACE_NEEDED = 1_300_000_000;
