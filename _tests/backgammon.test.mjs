import test from "node:test";
import assert from "node:assert/strict";
import {
  newGame, players, color, pipCount, legalMoves, roll, remainingDice, play, undo,
  confirmTurn, canDouble, offerDouble, answerDouble, rollOpeningDie,
} from "../backgammon/game.mjs";

function position(counts, player = "white", bar = {}) {
  const game = newGame();
  game.player = player;
  game.opening = null;
  Object.assign(game.bar, bar);
  game.points.fill(0);
  Object.assign(game.points, counts);
  for (const side of players) {
    const onBoard = game.points.reduce((n, p) => n + Math.max(0, p * color(side)), 0);
    game.off[side] = 15 - game.bar[side] - onBoard;
  }
  return game;
}

test("each side rolls once, in either order, and the winner plays the opening pair", () => {
  const pending = rollOpeningDie(newGame(), "black", 4);
  assert.deepEqual(pending.opening, [null, 4]);
  assert.equal(pending.player, null);
  assert.equal(canDouble(pending), false);
  assert.deepEqual(legalMoves(pending), []);
  assert.equal(rollOpeningDie(pending, "black", 5), pending);
  assert.equal(roll(pending, [3, 6]), pending);
  const start = rollOpeningDie(pending, "white", 6);
  assert.equal(start.player, "white");
  assert.deepEqual(start.dice, [6, 4]);
  assert.equal(rollOpeningDie(start, "black", 1), start);
  const partial = play(start, { from: 8, to: 2, die: 6 });
  assert.deepEqual(undo(partial), start);
  const next = confirmTurn(play(partial, { from: 6, to: 2, die: 4 }));
  assert.equal(next.player, "black");
  assert.equal(next.opening, null);
  assert.equal(canDouble(next), true);
});

test("a tied opener requires both players to roll again", () => {
  const tied = rollOpeningDie(rollOpeningDie(newGame(), "white", 5), "black", 5);
  assert.deepEqual(tied.opening, [5, 5]);
  assert.equal(tied.player, null);
  assert.deepEqual(tied.dice, []);
  assert.equal(confirmTurn(tied), tied);
  const again = rollOpeningDie(tied, "white", 2);
  assert.deepEqual(again.opening, [2, null]);
  const start = rollOpeningDie(again, "black", 4);
  assert.equal(start.player, "black");
  assert.deepEqual(start.dice, [2, 4]);
  assert.deepEqual(newGame(start).opening, [null, null]);
});

test("the round log keeps only confirmed positions and resolved cube offers", () => {
  const start = roll(newGame(), [3, 1]);
  const retry = undo(play(start, { from: 24, to: 21, die: 3 }));
  const moved = play(play(retry, { from: 8, to: 5, die: 3 }), { from: 6, to: 5, die: 1 });
  assert.deepEqual(moved.history, []);
  const offered = offerDouble(confirmTurn(moved));
  assert.equal(offered.history.length, 1);
  assert.deepEqual(offered.history[0].points, start.points);
  assert.deepEqual(offered.history[0].played.points, moved.points);
  const end = answerDouble(offered, false);
  assert.equal(end.history[1].response, "pass");
  assert.deepEqual(newGame(end).history, []);
});

test("the higher opening die wins and both values must be played", () => {
  const first = newGame();
  for (const side of players) assert.equal(pipCount(first, side), 167);
  assert.equal(roll(first, [2, 2]), first);
  assert.equal(roll(first, [5, 8]), first);
  assert.equal(roll(first, [6, 3]).player, "white");
  const start = roll(first, [3, 6]);
  assert.equal(start.player, "black");
  assert.equal(roll(start, [2, 3]), start);
  assert.equal(offerDouble(start), start);
  const partial = play(start, { from: 1, to: 7, die: 6 });
  assert.deepEqual(remainingDice(partial), [3]);
  assert.equal(confirmTurn(partial), partial);
  const complete = play(partial, { from: 17, to: 20, die: 3 });
  assert.equal(pipCount(complete, "black"), 158);
  assert.deepEqual(undo(undo(complete)), start);
  const next = confirmTurn(complete);
  assert.equal(next.player, "white");
  assert.equal(undo(next), next);
});

test("a player must enter from the bar, can hit on entry, and can undo both", () => {
  const game = roll(position({ 24: -2, 21: -1, 12: 1 }, "white", { white: 1 }), [1, 4]);
  const entry = { from: "bar", to: 21, die: 4, hit: true };
  assert.deepEqual(legalMoves(game), [entry]);
  assert.equal(play(game, { from: 12, to: 11, die: 1 }), game);
  const hit = play(game, entry);
  assert.deepEqual(hit.bar, { white: 0, black: 1 });
  assert.equal(hit.points[21], 1);
  assert.equal(pipCount(hit, "black"), 27);
  assert.deepEqual(undo(hit), game);
  const moved = play(hit, { from: 21, to: 20, die: 1 });
  assert.equal(confirmTurn(moved).player, "black");
});

test("a closed board allows a pass but never entry through a block", () => {
  const game = roll(position({ 1: 2, 5: 2, 19: -3 }, "black", { black: 1 }), [5, 1]);
  assert.deepEqual(legalMoves(game), []);
  assert.equal(confirmTurn(game).player, "white");
});

test("the lower die can be required first to make both moves", () => {
  const game = roll(position({ 8: 1, 2: -2 }), [6, 2]);
  assert.deepEqual(legalMoves(game), [{ from: 8, to: 6, die: 2, hit: false }]);
  const moved = play(game, legalMoves(game)[0]);
  assert.deepEqual(legalMoves(moved), [{ from: 6, to: "off", die: 6, hit: false }]);
});

test("an otherwise legal choice is excluded if it would strand the other die", () => {
  const game = roll(position({ 10: 1, 6: 1, 5: -2 }), [4, 1]);
  assert.deepEqual(legalMoves(game), [
    { from: 6, to: 2, die: 4, hit: false },
    { from: 10, to: 9, die: 1, hit: false },
  ]);
  assert.equal(play(game, { from: 10, to: 6, die: 4 }), game);
});

test("use the larger die when either value alone can enter", () => {
  const game = roll(position({ 7: 2 }, "black", { black: 1 }), [2, 5]);
  assert.deepEqual(legalMoves(game), [{ from: "bar", to: 5, die: 5, hit: false }]);
});

test("doubles require all four moves where possible and support repeated undo", () => {
  const start = roll(position({ 2: -1 }, "black"), [5, 5]);
  let game = start;
  for (let i = 1; i <= 4; i++) {
    assert.equal(confirmTurn(game), game);
    game = play(game, legalMoves(game)[0]);
    assert.equal(game.points[2 + i * 5], -1);
    assert.equal(remainingDice(game).length, 4 - i);
  }
  assert.equal(confirmTurn(game).player, "white");
  for (let i = 0; i < 4; i++) game = undo(game);
  assert.deepEqual(game, start);
});

test("an oversized die bears off the farthest checker only when all are home", () => {
  const outside = roll(position({ 2: 1, 7: 1 }), [6, 2]);
  assert.ok(legalMoves(outside).every(move => move.to !== "off"));
  const home = roll(position({ 21: -1, 23: -1 }, "black"), [5, 2]);
  assert.ok(legalMoves(home).some(m => m.from === 21 && m.to === "off" && m.die === 5));
  assert.ok(!legalMoves(home).some(m => m.from === 23 && m.die === 5));
  assert.ok(legalMoves(home).some(m => m.from === 23 && m.to === "off" && m.die === 2));
});

test("taking a double transfers ownership and passing a redouble costs the old value", () => {
  assert.equal(canDouble(newGame()), false);
  const offer = offerDouble(position({ 1: -1, 10: 1 }));
  assert.equal(roll(offer, [5, 1]), offer);
  const taken = answerDouble(offer, true);
  assert.equal(taken.player, "white");
  assert.equal(taken.owner, "black");
  assert.equal(taken.cube, 2);
  assert.equal(canDouble(taken), false);
  const rolled = roll(taken, [3, 4]);
  const next = confirmTurn(play(play(rolled, { from: 10, to: 7, die: 3 }), { from: 7, to: 3, die: 4 }));
  assert.equal(canDouble(next), true);
  const result = answerDouble(offerDouble(next), false);
  assert.deepEqual(result.scores, { white: 0, black: 2 });
  assert.equal(result.result.winner, "black");
  assert.equal(roll(result, [2, 4]), result);
  assert.equal(newGame(result).number, 2);
  assert.deepEqual(newGame(result).scores, result.scores);
  assert.equal(newGame(result).cube, 1);
});

for (const [kind, points, counts, bar] of [
  ["Single", 2, { 19: -14 }],
  ["Gammon", 4, { 19: -15 }],
  ["Backgammon", 6, { 19: -14, 6: -1 }],
  ["Backgammon", 6, { 19: -14 }, { black: 1 }],
]) {
  test(kind + " with a doubled cube" + (bar ? " and a checker on the bar" : ""), () => {
    const game = roll({ ...position({ 1: 1, ...counts }, "white", bar), cube: 2 }, [3, 2]);
    const end = play(game, legalMoves(game)[0]);
    assert.equal(end.result, null);
    assert.deepEqual(undo(end), game);
    const result = confirmTurn(end);
    assert.deepEqual(result.result, { winner: "white", kind, points });
    assert.equal(result.scores.white, points);
    assert.equal(undo(result), result);
    assert.equal(confirmTurn(result), result);
  });
}
