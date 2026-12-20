import {
  players, playerName as name, opponent, newGame, legalMoves, canDouble,
} from "./game.mjs?v=4";
import { drawBoard, bindBoard, animateMove } from "./board.js?v=4";
import { $, drawControls, modal, menu, chooseDice } from "./controls.js?v=6";
import { applyAction } from "./turn-action.mjs?v=1";
import { connectedGame } from "./session.mjs?v=1";
import { createLanPeer } from "./lan.mjs?v=1";
import { openPairing } from "./pairing.js?v=1";
import { trackRound, reportBody } from "./review.js?v=5";

const saveKey = "backgammon.v1";
let game = newGame();
let upper = "black";
let muted = false;
let from = null;
let die = null;
let moves = [];
let audio;
let peer, session, localSide, dismissPairing, tabletop;

function endLan(notice) {
  const closing = peer;
  peer = null;
  closing?.close();
  dismissPairing?.();
  dismissPairing = null;
  session = localSide = null;
  if (tabletop) {
    const saved = tabletop;
    tabletop = null;
    upper = saved.upper;
    trackRound([], refreshReport);
    update(saved.game);
  }
  if (notice) {
    $("dialog[open]")?.close();
    modal(false, "Wi-Fi game disconnected", "<p>Both devices need to be on the same network with device-to-device connections allowed. Pair again to start a new game. Your tabletop game is unchanged.</p>", [["OK"]]);
  }
}

function pairGame() {
  let pairingPeer;
  function start(side) {
    const old = peer;
    peer = null;
    old?.close();
    const current = createLanPeer({
      onOpen() {
        if (current !== peer) return;
        dismissPairing?.();
        dismissPairing = null;
        tabletop = { game, upper };
        localSide = side;
        upper = opponent(side);
        session = connectedGame(side, { read: () => game, update, send: msg => current.send(msg) });
        trackRound([], refreshReport);
        update(newGame());
      },
      onMessage(message) {
        if (current !== peer || !session) return;
        try { session.receive(message); } catch { endLan(true); }
      },
      onClose() { if (current === peer) endLan(true); },
    });
    peer = pairingPeer = current;
    return current;
  }
  dismissPairing = openPairing({
    host: () => start("white").offer(),
    join: text => start("black").answer(text),
    accept: text => pairingPeer.accept(text),
    cancel: () => {
      if (peer === pairingPeer) peer = null;
      pairingPeer?.close();
    },
  });
}

function act(side, action) {
  if (session) {
    if (localSide !== side) return;
    try { session.act(action); } catch { endLan(true); }
  } else {
    const next = applyAction(game, side, action);
    if (next !== game) update(next);
  }
}

function flipBoard() {
  upper = opponent(upper);
  draw();
  save();
}

const rotateDialog = side => !localSide && side === upper;

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(saveKey));
    const g = saved?.game;
    if (!g || g.points.length !== 25 || !g.points.every(v => Number.isInteger(v) && Math.abs(v) <= 15)) return;
    if (!players.every(side => [g.scores, g.off, g.bar].every(row => Number.isInteger(row[side])))) return;
    if (![null, ...players].includes(g.player) || !Number.isInteger(g.cube) || !Number.isInteger(g.number)) return;
    if (!Array.isArray(g.moves) || !g.dice.every(n => Number.isInteger(n) && n >= 1 && n <= 6)) return;
    if (!g.player && !g.opening) g.opening = [null, null];
    if (g.opening && (g.opening.length !== 2 ||
      !g.opening.every(n => n === null || (Number.isInteger(n) && n >= 1 && n <= 6)))) return;
    if (g.player && !g.opening?.every(Boolean)) g.opening = null;
    if (!Array.isArray(g.history)) {
      g.history = [];
      g.partial = !!g.player && !g.opening;
    }
    game = g;
    muted = !!saved.muted;
    upper = saved.upper === "white" ? "white" : "black";
  } catch { /* Storage may be unavailable in private browsing. */ }
}

function save() {
  if (session) return;
  try {
    localStorage.setItem(saveKey, JSON.stringify({ game, upper, muted }));
  } catch { /* Play can continue in memory. */ }
}

function sound(type) {
  if (muted || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume();
  const hits = type === "roll" ? [0, .05, .08, .15, .21, .3] : type === "confirm" ? [0, .095] : [0];
  hits.forEach((delay, i) => {
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    const at = audio.currentTime + delay;
    const pitch = type === "confirm" ? [440, 660][i] : 490 + 130 * (i % 3);
    tone.type = type === "confirm" ? "sine" : "triangle";
    tone.frequency.setValueAtTime(pitch, at);
    if (type !== "confirm") tone.frequency.exponentialRampToValueAtTime(120, at + .046);
    gain.gain.setValueAtTime(.13, at);
    gain.gain.exponentialRampToValueAtTime(.0001, at + (type === "confirm" ? .28 : .06));
    tone.connect(gain).connect(audio.destination);
    tone.start(at);
    tone.stop(at + .29);
  });
}

function draw() {
  const myTurn = !localSide || localSide === game.player;
  $(".table").classList.toggle("network", !!localSide);
  drawBoard(game, upper, myTurn ? moves : [], from, die);
  if (!myTurn) $("#stake").disabled = true;
  drawControls(game, upper, moves, from, die, localSide);
}

function refreshReport() {
  if (!game.result) return;
  drawControls(game, upper, moves, from, die, localSide);
  if ($("dialog").open && $("#report")) $("#report").innerHTML = reportBody(game);
}

function analysis(side) {
  modal(rotateDialog(side), "Round analysis", '<div id="report" aria-live="polite">' + reportBody(game) + '</div>',
    [["Back to board"]]);
  $("#report").onclick = e => {
    if (e.target.closest("[data-retry]")) trackRound(game.history, refreshReport);
  };
}

function update(next) {
  game = next;
  moves = legalMoves(game);
  from = die = null;
  trackRound(game.history, refreshReport);
  save();
  draw();
}

function throwDice(side) {
  if (game.dice.length || game.result || game.offered) return;
  const random = () => 1 + Math.floor(Math.random() * 6);
  const opening = !game.player;
  act(side, { type: "roll", dice: opening ? [random()] : [random(), random()] });
  const selector = opening ? ".dice ." + side : ".dice .die";
  for (const button of document.querySelectorAll(selector)) button.classList.add("rolling");
  sound("roll");
}

function makeMove(move, drag = false) {
  const submit = () => act(game.player, { type: "move", from: move.from, to: move.to, die: move.die });
  if (drag || localSide === "black") submit();
  else animateMove(move, game.player, submit);
  sound("move");
}

function takeBack() {
  const move = game.moves.at(-1);
  if (move && !game.result && (!localSide || localSide === game.player)) {
    const submit = () => act(game.player, { type: "back" });
    if (localSide === "black") submit();
    else animateMove(move, game.player, submit, true);
    sound("move");
  }
}

function destination(to, side) {
  if (!from || (to === "off" && side !== game.player)) return;
  const options = moves.filter(m => m.from === from && m.to === to);
  return options.find(m => m.die === die) || options[0];
}

bindBoard({
  tap(id, side) {
    if (localSide && localSide !== game.player) return;
    const target = destination(id, side);
    if (target) return makeMove(target);
    const available = moves.filter(m => m.from === id && side === game.player);
    if (die) {
      const move = available.find(m => m.die === die);
      if (move) return makeMove(move);
    }
    from = available.length && from !== id ? id : null;
    die = null;
    draw();
  },
  select(id) {
    from = id;
    die = null;
    draw();
  },
  drop(id, side) {
    const move = destination(id, side);
    if (move) return makeMove(move, true);
    from = null;
    draw();
  },
});

function selectDie(value) {
  if (from) {
    const move = moves.find(m => m.from === from && m.die === value);
    if (move) makeMove(move);
  } else {
    die = value === die ? null : value;
    draw();
  }
}

function double() {
  if (game.offered || game.result) return;
  if (localSide && localSide !== game.player) return;
  const top = rotateDialog(game.player);
  if (canDouble(game)) {
    modal(top, "Offer a double?", `<p>${name(game.player)} can raise the stake from ${game.cube} to ${game.cube * 2}.
      ${name(opponent(game.player))} can take or pass.</p>`,
    [["Cancel"], ["Offer double", () => act(game.player, { type: "double" })]]);
  } else {
    const owner = game.owner ? name(game.owner) + " owns the cube." : "The cube is centered.";
    const when = game.owner ? `Only ${name(game.owner)} can offer the next double, before rolling.` :
      "Either player can offer a double before rolling, after the opening turn.";
    modal(top, "Doubling cube", `<p>The stake is ${game.cube}. ${owner}</p><p>${when}</p>`, [["Got it"]]);
  }
}

function settings(side) {
  const top = rotateDialog(side);
  menu(top, muted, {
    new: !session && (() => modal(top, "New game?", "<p>Start over with a fresh board and reset both scores?</p>",
      [["Cancel"], ["New game", () => update(newGame())]])),
    lan: session ? () => modal(false, "Leave Wi-Fi game?", "<p>This ends the connected game for both players and returns you to your tabletop board.</p>",
      [["Cancel"], ["Leave game", () => endLan(false)]]) : pairGame,
    flip: flipBoard,
    sound: () => {
      muted = !muted;
      save();
      sound("move");
    },
    help: () => modal(top, "How to play", $("#instructions").innerHTML, [["Got it"]]),
  });
}

const actions = {
  menu: settings,
  flip: flipBoard,
  analysis,
  throw: throwDice,
  manual: side => chooseDice(game, side, rotateDialog(side), dice => act(side, { type: "roll", dice })),
  double,
  take: side => act(side, { type: "take" }),
  pass: side => act(side, { type: "pass" }),
  back: takeBack,
  confirm: side => {
    act(side, { type: "confirm" });
    sound("confirm");
  },
  next: side => act(side, { type: "next" }),
};
for (const seat of document.querySelectorAll(".seat")) {
  seat.onclick = e => {
    const button = e.target.closest("button:not(:disabled)");
    if (!button) return;
    if (button.classList.contains("die")) {
      if (game.dice.length) selectDie(Number(button.dataset.die));
      else throwDice(seat.id);
    } else {
      actions[button.dataset.action](seat.id);
    }
  };
}
$("#stake").onclick = double;

document.addEventListener("keydown", e => {
  if ($("dialog[open]")) return;
  if (e.key === "Escape") {
    from = die = null;
    draw();
  }
  if (e.key === "z" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    takeBack();
  }
});

restore();
update(game);
