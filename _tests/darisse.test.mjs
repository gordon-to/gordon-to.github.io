import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const file = path => readFileSync(new URL("../darisse/" + path, import.meta.url));
const pieces = runInNewContext(file("score.js").toString() + "\npieces");
const playback = [0, 1, 2, 3, 0, 1, 2, 4];

test("the two endings and the repeat cover all 759 attacks in the recordings", () => {
  assert.equal(pieces.length, 3);
  let attacks = 0;
  for (const [i, piece] of pieces.entries()) {
    assert.equal(piece.rows.length, 5);
    assert.equal(piece.rows.flatMap(row => row.bars.flat()).length, [99, 164, 236][i]);
    assert.equal(piece.beat, i === 2 ? 900 : 600);
    for (const index of playback) {
      const heads = piece.rows[index].bars.flat();
      attacks += heads.filter(([, , , , continuation]) => !continuation).length;
    }
    // The final bar broadens into a fermata, followed by the piano release.
    const tail = piece.duration - (31 * 3 * piece.beat + piece.final[3]);
    assert.ok(tail > 0 && tail < 3 * piece.beat);
  }
  assert.equal(attacks, 759);
});

test("each notehead lies on its manuscript bar and lights in time order", () => {
  for (const { rows, final, beat } of pieces) {
    for (const [i, { bars, edges, box, image }] of rows.entries()) {
      assert.equal(bars.length, 4);
      assert.equal(edges.length, 5);
      assert.ok(file(image).includes("Copyright Adam Gordon. All rights reserved."));
      for (const [j, notes] of bars.entries()) {
        assert.equal(notes[0][2], 0);
        let previous = 0;
        for (const [x, y, onset, release] of notes) {
          assert.ok(x > edges[j] && x < edges[j + 1]);
          assert.ok(y > box[1] && y < box[1] + box[3]);
          assert.ok(previous <= onset && onset < release);
          assert.ok(onset < (i === 4 && j === 3 ? final[3] : beat * 3));
          previous = onset;
        }
      }
    }
  }
});

test("the player and MP3s carry the composer and rights credits", () => {
  const page = file("index.html").toString();
  const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(page, /Gilbert Darisse/);
  assert.match(page, /Composition © Adam Gordon/);
  assert.match(page, /Recordings ℗ 2026 Adam Gordon/);
  assert.doesNotMatch(page, /creativecommons\.org/i);
  for (const { audio } of pieces) {
    const mp3 = file(audio);
    assert.equal(mp3.toString("ascii", 0, 3), "ID3");
    const size = mp3.subarray(6, 10).reduce((n, b) => n * 128 + b, 0);
    const tags = mp3.subarray(10, 10 + size);
    for (const credit of ["Gilbert Darisse", "Composition © Adam Gordon", "℗ 2026 Adam Gordon", "All rights reserved."]) {
      assert.ok(tags.includes(Buffer.from(credit, "utf16le")));
    }
    // MPEG-1 Layer III, bitrate index 14 (320 kbps), 44.1 kHz.
    assert.equal(mp3.readUInt16BE(10 + size) & 0xfffe, 0xfffa);
    assert.equal(mp3[12 + size] & 0xfc, 0xe0);
  }
});
