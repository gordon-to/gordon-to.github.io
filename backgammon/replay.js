import { opponent, playerName } from "./game.mjs?v=8";
import { drawBoard, drawArrows } from "./board.js?v=8";

export function openReplay(round, upper, rotated, onClose) {
  const table = document.querySelector(".table");
  const board = document.querySelector("#board");
  const panel = document.querySelector("#replay-info");
  const controls = document.querySelector("#replay-controls");
  const field = name => panel.querySelector(`[data-field="${name}"]`);
  const button = name => controls.querySelector(`[data-replay="${name}"]`);
  const history = round.history;
  let turn = 1;
  const turns = history.map(entry => entry.response ? turn : turn++);
  const cache = new Map();
  let index = 0, view = "before", worker, pending = null, stopped = false;
  const modes = ["before", "played", "best"];
  const previousFocus = document.activeElement;

  function render() {
    const entry = history[index];
    const evaluation = cache.get(index);
    const played = view === "played";
    const best = view === "best";
    const position = (best ? evaluation?.bestBoard : played ? entry.played : null) || entry;
    const off = { white: 15 - position.bar.white, black: 15 - position.bar.black };
    for (const n of position.points) off[n < 0 ? "black" : "white"] -= Math.abs(n);
    const taken = played && entry.response === "take";
    drawBoard({ ...position, off, player: entry.player, cube: taken ? 2 * entry.cube : entry.cube,
      owner: taken ? opponent(entry.player) : entry.owner }, upper, [], null, null);
    field("position").textContent = `${round.partial ? "Partial replay" : "Game " + round.number} · Turn ${turns[index]} · ${playerName(entry.player)} ${entry.response ? "offered a double" : "rolled " + entry.dice.join("–")}`;
    const actual = entry.response ? `Double / ${entry.response === "pass" ? "Pass" : "Take"}` : entry.moves?.map(([a, b]) => `${a}/${b}`).join(" ");
    field("played").textContent = evaluation?.played ?? (actual || (entry.moves?.length === 0 ? "No legal move" : "See played position"));
    field("best").textContent = evaluation?.best ?? (evaluation === null ? "Analysis unavailable" : "Analyzing…");
    const matched = !!evaluation?.matched;
    const playedKind = matched ? "match" : evaluation ? "played" : "pending";
    const playedMoves = entry.moves ?? evaluation?.playedMoves ?? [];
    const sets = view !== "before" || entry.response ? [] : [
      { kind: playedKind, moves: playedMoves },
      ...(matched || !evaluation?.bestMoves ? [] : [{ kind: "best", moves: evaluation.bestMoves }]),
    ];
    drawArrows(entry.player, sets);
    field("played").parentElement.dataset.key = playedKind;
    field("best").parentElement.dataset.key = matched ? "match" : "best";
    const odds = best ? evaluation?.bestBlueWin : played ? evaluation?.playedBlueWin : evaluation?.blueWin;
    const meter = field("meter");
    meter.hidden = !Number.isFinite(odds);
    const label = Number.isFinite(odds) ? `Blue ${(odds * 100).toFixed(1)}% · Violet ${((1 - odds) * 100).toFixed(1)}%` : evaluation === null ? "Unavailable" : "Calculating…";
    field("odds").textContent = label;
    field("basis").textContent = view === "before" ? "Pre-roll win chance" : entry.response === "pass" ? "Result after pass" : best ? "Win chance after best move" : "Win chance after play";
    if (!meter.hidden) {
      meter.value = odds;
      meter.title = label;
      meter.setAttribute("aria-valuetext", label);
    }
    for (const mode of modes) button(mode).setAttribute("aria-pressed", String(view === mode));
    button("best").disabled = !evaluation?.bestBoard;
    button("prev").disabled = index === 0;
    button("next").disabled = index === history.length - 1;
    field("step").textContent = `${index + 1} of ${history.length}`;
  }

  function request() {
    if (pending !== null || cache.has(index)) return;
    try {
      if (!worker) {
        worker = new Worker(new URL("./replay-worker.js?v=2", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }) => {
          if (stopped) return;
          cache.set(data.id, data.evaluation ?? null);
          pending = null;
          render();
          request();
        };
        worker.onerror = () => {
          worker.terminate();
          worker = null;
          cache.set(pending, null);
          cache.set(index, null);
          pending = null;
          render();
        };
      }
      worker.postMessage({ id: index, entry: history[index] });
      pending = index;
    } catch {
      cache.set(index, null);
      render();
    }
  }

  function close() {
    if (stopped) return;
    stopped = true;
    worker?.terminate();
    resized.disconnect();
    drawArrows(null);
    controls.onclick = null;
    document.removeEventListener("keydown", keys);
    table.classList.remove("replaying", "replay-rotated");
    panel.hidden = controls.hidden = true;
    board.inert = false;
    onClose();
    if (previousFocus?.isConnected) previousFocus.focus();
    else document.querySelector(".seat:not(.upper) .menu-toggle")?.focus();
  }

  function step(by) {
    const next = Math.max(0, Math.min(history.length - 1, index + by));
    if (next === index) return;
    index = next;
    view = "before";
    render();
    request();
  }
  function keys(e) {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowRight") step(1);
    else return;
    e.preventDefault();
  }
  controls.onclick = e => {
    const action = e.target.closest("button")?.dataset.replay;
    if (action === "close") close();
    else if (action === "prev" || action === "next") step(action === "prev" ? -1 : 1);
    else if (modes.includes(action)) { view = action; render(); }
  };
  document.addEventListener("keydown", keys);
  table.classList.add("replaying");
  table.classList.toggle("replay-rotated", rotated);
  panel.hidden = controls.hidden = false;
  board.inert = true;
  render();
  request();
  const resized = new ResizeObserver(render);
  resized.observe(board);
  button("close").focus();
  return close;
}
