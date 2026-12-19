import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { newGame, roll, play, confirmTurn, offerDouble, answerDouble } from "../backgammon/game.mjs";
import { analyze, newAnalysis } from "../backgammon/analysis.mjs";
import { createEngine } from "../backgammon/grebe/js/engine.mjs";
import createModule from "../backgammon/grebe/dist/bgdb-engine.mjs";

const file = path => readFile(new URL("../backgammon/grebe/" + path, import.meta.url));
const engine = await createEngine({
  createModule,
  weights: await file("data/puretd-prob5-512-512-256-256.bin"),
  bearoff: await file("data/bearoff-os6-u16.bin"),
  wasmBinary: await file("dist/bgdb-engine.wasm"),
});

function review(game) {
  const report = newAnalysis();
  for (const entry of game.history) analyze(engine, report, entry);
  return report;
}

test("the same opening roll has the same luck regardless of play or seat", () => {
  const start = roll(newGame(), [3, 1]);
  const best = confirmTurn(play(play(start, { from: 8, to: 5, die: 3 }), { from: 6, to: 5, die: 1 }));
  const other = roll(newGame(), [1, 3]);
  const miss = confirmTurn(play(play(other, { from: 17, to: 20, die: 3 }), { from: 17, to: 18, die: 1 }));
  const blue = review(best).white;
  const violet = review(miss).black;
  assert.equal(blue.luck, violet.luck);
  assert.ok(blue.luck > 0);
  assert.deepEqual(blue.checker, { loss: 0, count: 1 });
  assert.ok(violet.checker.loss > 0);
  assert.equal(violet.cube.count, 0);
  assert.match(violet.miss.best, /17\/20/);
});

test("a declined opening-position double rates each cube choice without inventing a roll", () => {
  const game = { ...newGame(), player: "white", opening: null };
  const { white, black } = review(answerDouble(offerDouble(game), false));
  assert.equal(white.cube.count, 1);
  assert.equal(black.cube.count, 1);
  assert.equal(white.miss.best, "Roll");
  assert.equal(black.miss.best, "Take");
  assert.equal(white.rolls + black.rolls, 0);
});
