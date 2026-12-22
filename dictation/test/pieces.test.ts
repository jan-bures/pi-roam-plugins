// Where a recording is cut.
import assert from "node:assert/strict";
import { it } from "node:test";
import { SAMPLE_RATE } from "../plugin/limits.ts";
import { PIECE_MAX, piecesOf } from "../plugin/pieces.ts";

const at = (seconds: number) => seconds * SAMPLE_RATE;

it("gives nothing for a recording without speech", () => {
	assert.deepEqual(piecesOf([], new Float32Array(at(5))), []);
});

it("keeps a short recording whole, with a margin around the speech", () => {
	const speech = [
		{ start: at(1), end: at(4) },
		{ start: at(4.5), end: at(9) },
	];
	assert.deepEqual(piecesOf(speech, new Float32Array(at(10))), [{ start: at(0.7), end: at(9.3) }]);
});

it("gives what follows a real pause a piece of its own, but no scrap", () => {
	const speech = [
		{ start: 0, end: at(1) },
		{ start: at(2), end: at(5) },
		{ start: at(6), end: at(9) },
	];
	assert.deepEqual(piecesOf(speech, new Float32Array(at(9))), [
		{ start: 0, end: at(5.3) },
		{ start: at(5.7), end: at(9) },
	]);
});

it("cuts a long recording in its pauses, no piece over another", () => {
	const speech = Array.from({ length: 10 }, (_, each) => ({ start: at(each * 6), end: at(each * 6 + 5.8) }));
	const pieces = piecesOf(speech, new Float32Array(at(60)));
	assert.ok(pieces.length >= 3);
	for (const [each, piece] of pieces.entries()) {
		assert.ok(piece.end - piece.start <= PIECE_MAX + at(0.6));
		if (each > 0) assert.ok(piece.start >= pieces[each - 1]!.end);
		assert.ok(!speech.some(({ start, end }) => piece.start > start && piece.start < end), "never inside speech");
	}
});

it("cuts speech without a pause at its quietest moment", () => {
	const samples = new Float32Array(at(30)).fill(0.5);
	samples.fill(0, at(14), at(14.2));
	const [first, second] = piecesOf([{ start: 0, end: at(30) }], samples);
	assert.ok(first!.end > at(14) && first!.end < at(14.2));
	assert.equal(second!.start, first!.end);
	assert.equal(second!.end, at(30));
});
