import test from "node:test";
import assert from "node:assert/strict";
import { newGame, legalMoves } from "../backgammon/game.mjs";
import { connectedGame } from "../backgammon/session.mjs";

function seat(side) {
  let game = newGame();
  const queue = [];
  const session = connectedGame(side, {
    read: () => game, update: next => { game = next; }, send: message => queue.push(structuredClone(message)),
  });
  return { ...session, get game() { return game; }, deliver(to) { for (const item of queue.splice(0)) to.receive(item); } };
}

test("crossed opening rolls, moves, undo and cube replies converge without sharing snapshots", () => {
  const host = seat("white"), guest = seat("black");
  assert.ok(guest.act({ type: "roll", dice: [4] }));
  assert.equal(guest.act({ type: "roll", dice: [6] }), false);
  host.act({ type: "roll", dice: [2] });
  const sync = () => { guest.deliver(host); host.deliver(guest); assert.deepEqual(host.game, guest.game); };
  sync();
  assert.equal(host.game.player, "black");
  const move = () => ({ type: "move", ...legalMoves(guest.game)[0] });
  assert.equal(host.act(move()), false);
  assert.ok(guest.act(move())); sync();
  assert.ok(guest.act({ type: "back" })); sync();
  assert.equal(host.game.moves.length, 0);
  while (legalMoves(guest.game).length) { assert.ok(guest.act(move())); sync(); }
  assert.ok(guest.act({ type: "confirm" })); sync();
  host.act({ type: "double" }); sync();
  assert.equal(host.act({ type: "pass" }), false);
  assert.ok(guest.act({ type: "pass" })); sync();
  assert.equal(host.game.scores.white, 1);
  assert.ok(guest.act({ type: "next" })); sync();
  assert.equal(host.game.number, 2);
});

test("a peer cannot choose the host seat or replay an earlier turn", () => {
  const host = seat("white");
  const request = { type: "request", revision: 0, actor: "white", action: { type: "roll", dice: [5] } };
  host.receive(request);
  assert.deepEqual(host.game.opening, [null, 5]);
  host.act({ type: "roll", dice: [1] });
  host.receive({ ...request, action: { type: "move", ...legalMoves(host.game)[0] } });
  assert.equal(host.game.moves.length, 0);
});
