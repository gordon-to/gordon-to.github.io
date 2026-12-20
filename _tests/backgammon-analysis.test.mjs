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
  const { white, black, doubles } = review(answerDouble(offerDouble(game), false));
  assert.equal(doubles.length, 1);
  assert.ok(doubles[0].win > .5 && doubles[0].win < .6);
  assert.ok(doubles[0].offerGain < 0);
  assert.ok(doubles[0].takeGain > 0);
  assert.equal(white.cube.count, 1);
  assert.equal(black.cube.count, 1);
  assert.equal(white.miss.best, "Roll");
  assert.equal(black.miss.best, "Take");
  assert.equal(white.rolls + black.rolls, 0);
});

test("offers stay in turn order and a redouble uses the new doubler's win chance", () => {
  const game = { ...newGame(), player: "white", opening: null, off: { white: 11, black: 14 } };
  game.points.fill(0);
  game.points[1] = 4;
  game.points[24] = -1;
  const taken = answerDouble(offerDouble(game), true);
  const rolled = roll(taken, [1, 2]);
  const next = confirmTurn(play(play(rolled, { from: 1, to: "off", die: 1 }), { from: 1, to: "off", die: 2 }));
  const { doubles } = review(answerDouble(offerDouble(next), false));
  assert.deepEqual(doubles.map(d => [d.turn, d.player, d.cube, d.response]), [
    [1, "white", 1, "take"], [2, "black", 2, "pass"],
  ]);
  assert.ok(Math.abs(doubles[0].win - 1 / 6) < .001);
  assert.equal(doubles[1].win, 1);
  assert.ok(doubles[1].takeGain < 0);
});
