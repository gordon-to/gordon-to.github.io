import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { newGame, roll, play, confirmTurn, offerDouble, answerDouble, opponent } from "../backgammon/game.mjs";
import { analyze, evaluateReplay, newAnalysis } from "../backgammon/analysis.mjs";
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

function setup(player, { white = {}, black = {}, bar = {}, off = {} }) {
  const game = { ...newGame(), player, opening: null };
  game.points.fill(0);
  for (const [point, count] of Object.entries(white)) game.points[point] = count;
  for (const [point, count] of Object.entries(black)) game.points[point] = -count;
  return { ...game, bar: { white: 0, black: 0, ...bar }, off: { white: 0, black: 0, ...off } };
}

function mirror(game) {
  const points = Array(25).fill(0);
  for (let i = 1; i <= 24; i++) points[i] = 0 - game.points[25 - i];
  const swap = pair => ({ white: pair.black, black: pair.white });
  return {
    ...game, points, bar: swap(game.bar), off: swap(game.off),
    player: opponent(game.player), owner: game.owner && opponent(game.owner),
  };
}

function mirrorBoard({ points, bar }) {
  return {
    points: points.map((_, i) => i === 0 ? 0 : 0 - points[25 - i]),
    bar: { white: bar.black, black: bar.white },
  };
}

const flip = text => text.replace(/\d+/g, n => 25 - n);

function turn(game, dice, steps) {
  let next = roll(game, dice);
  for (const [from, to, die] of steps) next = play(next, { from, to, die });
  const done = confirmTurn(next);
  assert.equal(done.history.length, game.history.length + 1);
  return done;
}

const replay = game => evaluateReplay(engine, game.history.at(-1));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test("a replay lists the played and best checker steps and flags a play that matches the best", () => {
  const best = replay(turn(newGame(), [3, 1], [[8, 5, 3], [6, 5, 1]]));
  assert.equal(best.matched, true);
  assert.deepEqual(best.playedMoves, [[8, 5], [6, 5]]);

  const miss = replay(turn(newGame(), [1, 3], [[17, 20, 3], [17, 18, 1]]));
  assert.equal(miss.matched, false);
  assert.deepEqual(miss.playedMoves, [[17, 20], [17, 18]]);
  assert.deepEqual(miss.bestMoves.map(step => step.join("/")).sort(), ["17/20", "19/20"]);

  const start = setup("white", {
    white: { 1: 3, 2: 3, 3: 2, 4: 2, 5: 2 }, black: { 20: 3, 21: 3, 22: 3, 23: 2, 24: 2 }, off: { white: 3, black: 2 },
  });
  assert.deepEqual(replay(turn(start, [6, 5], [[5, "off", 5], [5, "off", 6]])).bestMoves, [[5, "off"], [5, "off"]]);
});

test("a replayed hit shows the best board with the opponent on the bar from either seat", () => {
  const start = setup("white", {
    white: { 24: 2, 13: 5, 8: 3, 6: 5 }, black: { 5: 1, 9: 4, 17: 3, 19: 5, 20: 2 },
  });
  const blue = replay(turn(start, [1, 3], [[13, 12, 1], [13, 10, 3]]));
  const violet = replay(turn(mirror(start), [1, 3], [[12, 13, 1], [12, 15, 3]]));

  assert.equal(blue.best, "6/5 8/5");
  assert.equal(blue.played, "13/12 13/10");
  assert.equal(blue.bestBoard.bar.black, 1);
  assert.equal(blue.bestBoard.points[5], 2);
  assert.equal(blue.bestBoard.points.reduce((sum, n) => sum + Math.max(n, 0), 0), 15);
  assert.ok(blue.bestBlueWin > blue.playedBlueWin);

  assert.equal(violet.best, flip(blue.best));
  assert.equal(violet.played, "12/13 12/15");
  assert.deepEqual(violet.bestBoard, mirrorBoard(blue.bestBoard));
  assert.ok(violet.bestBlueWin < violet.playedBlueWin);
  for (const key of ["blueWin", "playedBlueWin", "bestBlueWin"]) near(blue[key] + violet[key], 1);
});

test("a replayed opening play matches the confirmed board and rates a weaker play lower", () => {
  const best = confirmTurn(play(play(roll(newGame(), [3, 1]), { from: 8, to: 5, die: 3 }), { from: 6, to: 5, die: 1 }));
  const miss = confirmTurn(play(play(roll(newGame(), [1, 3]), { from: 17, to: 20, die: 3 }), { from: 17, to: 18, die: 1 }));
  const played = replay(best);
  const slipped = replay(miss);

  assert.equal(played.best, played.played);
  assert.deepEqual(played.bestBoard, { points: best.history[0].played.points, bar: best.history[0].played.bar });
  assert.equal(played.bestBlueWin, played.playedBlueWin);
  assert.ok(played.blueWin > .45 && played.blueWin < .55);
  assert.ok(played.bestBlueWin > played.blueWin);

  assert.equal(slipped.best, "19/20 17/20");
  assert.equal(slipped.played, "17/20 17/18");
  assert.ok(slipped.playedBlueWin > slipped.bestBlueWin);
  near(slipped.blueWin + played.blueWin, 1);
  near(slipped.bestBlueWin + played.bestBlueWin, 1);
});

test("the confirmed move list, including an empty one, is shown as played", () => {
  const game = turn(setup("white", { white: { 1: 1 }, black: { 24: 15 }, off: { white: 14 } }), [1, 2], [[1, "off", 2]]);
  const entry = game.history[0];
  assert.equal(evaluateReplay(engine, { ...entry, moves: [[1, "off"]] }).played, "1/off");
  assert.equal(evaluateReplay(engine, { ...entry, moves: [["bar", 22], [22, 20]] }).played, "bar/22 22/20");
  assert.throws(() => evaluateReplay(engine, { ...entry, played: { points: entry.points, bar: entry.bar } }), /missing from analysis/);
});

test("a blocked roll has no best play and rates the position after the pass", () => {
  const start = setup("white", {
    white: { 13: 14 }, bar: { white: 1 },
    black: { 19: 2, 20: 2, 21: 2, 22: 2, 23: 2, 24: 2, 12: 3 },
  });
  const passed = turn(start, [3, 3], []);
  const blue = replay(passed);
  const violet = replay(turn(mirror(start), [3, 3], []));
  for (const result of [blue, violet]) {
    assert.equal(result.best, "No legal move");
    assert.equal(result.played, "No legal move");
    assert.equal(result.bestBoard, null);
    assert.equal(result.bestBlueWin, null);
  }
  assert.ok(blue.blueWin < .05 && blue.playedBlueWin < .05);
  near(blue.blueWin + violet.blueWin, 1);
  near(blue.playedBlueWin + violet.playedBlueWin, 1);
  const entry = passed.history[0];
  assert.throws(() => evaluateReplay(engine, { ...entry, moves: [[13, 10]] }), /missing from analysis/);
  assert.equal(evaluateReplay(engine, { ...entry, moves: [] }).played, "No legal move");
});

test("bearing off the last checker is an exact win for the mover's color", () => {
  const start = setup("white", { white: { 1: 1 }, black: { 24: 15 }, off: { white: 14 } });
  const blue = replay(turn(start, [1, 2], [[1, "off", 2]]));
  const violet = replay(turn(mirror(start), [1, 2], [[24, "off", 2]]));
  assert.deepEqual([blue.best, blue.played, blue.bestBlueWin, blue.playedBlueWin], ["1/off", "1/off", 1, 1]);
  assert.deepEqual([violet.best, violet.played, violet.bestBlueWin, violet.playedBlueWin], ["24/off", "24/off", 0, 0]);
  assert.deepEqual(violet.bestBoard, mirrorBoard(blue.bestBoard));
  assert.ok(blue.bestBoard.points.every(n => n <= 0));
});

test("a bearoff replay keeps the hidden off checkers out of the board and mirrors across seats", () => {
  const start = setup("white", {
    white: { 1: 3, 2: 3, 3: 2, 4: 2, 5: 2 }, black: { 20: 3, 21: 3, 22: 3, 23: 2, 24: 2 }, off: { white: 3, black: 2 },
  });
  const blue = replay(turn(start, [6, 5], [[5, "off", 5], [5, "off", 6]]));
  const violet = replay(turn(mirror(start), [6, 5], [[20, "off", 5], [20, "off", 6]]));
  assert.equal(blue.best, "5/off 5/off");
  assert.equal(violet.best, "20/off 20/off");
  assert.equal(blue.bestBoard.points.reduce((sum, n) => sum + Math.max(n, 0), 0), 10);
  assert.deepEqual(violet.bestBoard, mirrorBoard(blue.bestBoard));
  assert.ok(blue.playedBlueWin > blue.blueWin);
  near(blue.playedBlueWin + violet.playedBlueWin, 1);
});

test("a cube take keeps the win chance and a pass is an exact win for the doubler", () => {
  const start = setup("white", {
    white: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 }, black: { 19: 2, 20: 3, 21: 3, 22: 3, 23: 2, 24: 2 },
  });
  const take = replay(answerDouble(offerDouble(start), true));
  const pass = replay(answerDouble(offerDouble(start), false));
  const violetPass = replay(answerDouble(offerDouble(mirror(start)), false));
  const violetTake = replay(answerDouble(offerDouble(mirror(start)), true));

  assert.equal(take.best, "Double / Take");
  assert.equal(take.played, "Double / Take");
  assert.equal(take.bestBoard, null);
  assert.ok(take.blueWin > .7 && take.blueWin < .85);
  assert.equal(take.playedBlueWin, take.blueWin);
  assert.equal(take.bestBlueWin, take.blueWin);
  assert.equal(take.matched, true);
  assert.equal(pass.matched, false);

  assert.equal(pass.played, "Double / Pass");
  assert.equal(pass.playedBlueWin, 1);
  assert.equal(pass.bestBlueWin, pass.blueWin);
  assert.equal(violetPass.playedBlueWin, 0);
  near(violetTake.blueWin + take.blueWin, 1);
  near(violetTake.playedBlueWin + take.playedBlueWin, 1);
});

test("cube advice marks a premature double, a double that should be passed and a play-on position", () => {
  const unclear = setup("white", { white: { 1: 4 }, black: { 24: 1 }, off: { white: 11, black: 14 } });
  const early = replay(answerDouble(offerDouble(unclear), false));
  assert.equal(early.best, "No double / Take");
  assert.equal(early.played, "Double / Pass");
  assert.ok(Math.abs(early.blueWin - 1 / 6) < .001);
  assert.equal(early.bestBlueWin, early.blueWin);
  assert.equal(early.matched, false);

  const strong = setup("white", {
    white: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 }, black: { 19: 3, 20: 4, 21: 4, 22: 2, 23: 1, 24: 1 },
  });
  const wrongTake = replay(answerDouble(offerDouble(strong), true));
  assert.equal(wrongTake.best, "Double / Pass");
  assert.equal(wrongTake.played, "Double / Take");
  assert.equal(wrongTake.bestBlueWin, 1);
  assert.equal(wrongTake.playedBlueWin, wrongTake.blueWin);
  const violetTake = replay(answerDouble(offerDouble(mirror(strong)), true));
  assert.equal(violetTake.bestBlueWin, 0);

  const certain = setup("white", { white: { 1: 1 }, black: { 24: 15 }, off: { white: 14 } });
  const tooGood = replay(answerDouble(offerDouble(certain), false));
  assert.equal(tooGood.best, "No double / Pass");
  assert.equal(tooGood.blueWin, 1);
});

test("the replay worker answers each request id with an evaluation or an error flag", async () => {
  const posted = [];
  globalThis.self = { postMessage: message => posted.push(message) };
  globalThis.fetch = async path => {
    const bytes = await file(String(path).replace("./grebe/", ""));
    return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
  };
  await import("../backgammon/replay-worker.js");
  const start = roll(newGame(), [3, 1]);
  const entry = confirmTurn(play(play(start, { from: 8, to: 5, die: 3 }), { from: 6, to: 5, die: 1 })).history[0];
  const originalError = console.error;
  console.error = () => {};
  try {
    await self.onmessage({ data: { id: 7, entry } });
    await self.onmessage({ data: { id: 8, entry: { ...entry, played: { points: entry.points, bar: entry.bar } } } });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(posted[0], { id: 7, evaluation: evaluateReplay(engine, entry) });
  assert.deepEqual(posted[1], { id: 8, error: true });
});
