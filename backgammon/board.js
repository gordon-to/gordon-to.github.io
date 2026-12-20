import { opponent, playerName } from "./game.mjs?v=4";

const board = document.querySelector("#board");
const cube = board.querySelector("#stake");
const points = [];
for (const [side, field] of board.querySelectorAll(".field").entries()) {
  for (let i = 0; i < 12; i++) {
    const point = document.createElement("button");
    point.className = i < 6 ? "point top" : "point bottom";
    const column = side * 6 + i % 6;
    points.push({ point, number: i < 6 ? 13 + column : 12 - column });
    field.append(point);
  }
}

const position = button => Number(button.dataset.spot) || button.dataset.spot;
const pieceAt = (spot, side) => {
  const node = board.querySelector(`[data-spot="${spot}"][data-side="${side}"]`);
  return node?.querySelector(".slot:last-child .piece, .edge:last-child");
};

function stack(side, count) {
  if (!count) return "";
  const slots = Array.from({ length: count }, (_, i) => {
    const total = i === count - 1 && count > 5 ?
      `<b class="count"><span>${count}</span><span>${count}</span></b>` : "";
    return `<span class="slot"><span class="piece ${side}">${total}</span></span>`;
  });
  return `<span class="stack">${slots.join("")}</span>`;
}

function fill(button, name, side, count, label = "") {
  const key = [name, side, count].join("-");
  if (button.dataset.contents === key) return;
  button.dataset.contents = key;
  button.dataset.side = side;
  button.dataset.spot = name;
  const tray = name === "off";
  const contents = tray ? `<span class="edge ${side}"></span>`.repeat(count) : stack(side, count);
  button.innerHTML = label + contents;
  const subject = tray ? "Bear off" : name === "bar" ? "Bar" : "Point " + name;
  button.dataset.label = subject + ", " + (side ? `${count} ${playerName(side)}` : "empty");
}

export function drawBoard(game, upper, moves, from, die) {
  board.classList.toggle("top-turn", game.player === upper);
  for (const { point, number } of points) {
    const id = upper === "black" ? number : 25 - number;
    const value = game.points[id];
    const side = value === 0 ? "" : value > 0 ? "white" : "black";
    fill(point, id, side, Math.abs(value), `<span class="number">${id}</span>`);
  }
  for (const spot of board.querySelectorAll(".bar, .tray")) {
    const side = spot.classList.contains("top") ? upper : opponent(upper);
    fill(spot, spot.dataset.spot, side, game[spot.dataset.spot][side]);
  }

  for (const spot of board.querySelectorAll("[data-spot]")) {
    const id = position(spot);
    const mine = spot.dataset.side === game.player;
    const source = mine && moves.some(m => m.from === id && (!die || die === m.die));
    const targets = moves.filter(m => m.from === from && m.to === id && (id !== "off" || mine));
    const target = targets.length > 0;
    const chosen = mine && id === from;
    spot.classList.toggle("source", source && !target);
    spot.classList.toggle("ready", !!die && source);
    spot.classList.toggle("chosen", chosen);
    spot.classList.toggle("target", target);
    spot.dataset.value = targets.map(m => m.die).join("/");
    spot.tabIndex = source || target ? 0 : -1;
    spot.setAttribute("aria-pressed", String(chosen));
    const action = target ? ", move here with " + spot.dataset.value : source ? ", movable" : "";
    spot.setAttribute("aria-label", spot.dataset.label + action);
  }

  for (const label of cube.children) label.textContent = game.cube;
  cube.disabled = !!game.result || game.offered;
  cube.classList.toggle("owned", !!game.owner);
  cube.classList.toggle("upper", game.owner === upper);
  const owner = game.owner ? "owned by " + playerName(game.owner) : "centered";
  cube.title = `Doubling cube, ${game.cube}, ${owner}`;
  cube.setAttribute("aria-label", cube.title);
}

export function animateMove(move, player, redraw, reverse = false) {
  if (document.documentElement.dataset.theme === "light" || matchMedia("(prefers-reduced-motion: reduce)").matches) return redraw();
  const path = [[move.from, move.to, player]];
  if (move.hit) path.push([move.to, "bar", opponent(player)]);
  const origins = path.map(([start, end, side]) =>
    pieceAt(reverse ? end : start, side)?.getBoundingClientRect());
  redraw();
  path.forEach(([start, end, side], i) => {
    const piece = pieceAt(reverse ? start : end, side);
    const origin = origins[i];
    if (!piece || !origin) return;
    const dest = piece.getBoundingClientRect();
    const x = origin.left - dest.left;
    const y = origin.top - dest.top;
    piece.animate([
      { transform: `translate(${x}px,${y}px) scale(1.08)` },
      { transform: "translate(0,0) scale(1)" },
    ], { duration: 215, easing: "ease-out" });
  });
}

export function bindBoard({ tap, select, drop }) {
  let drag = null;
  let dragged = false;
  const hitTest = e => document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-spot]");

  board.addEventListener("click", e => {
    if (dragged && e.detail) return;
    const spot = e.target.closest("[data-spot]");
    if (spot) tap(position(spot), spot.dataset.side);
  });

  board.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0) return;
    dragged = false;
    const source = e.target.closest(".source");
    if (!source) return;
    source.setPointerCapture(e.pointerId);
    drag = { source, pointer: e.pointerId, x: e.clientX, y: e.clientY };
  });

  board.addEventListener("pointermove", e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    const { source } = drag;
    if (!dragged) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 9) return;
      dragged = true;
      select(position(source));
      if (document.documentElement.dataset.theme === "light") return;
      const piece = source.querySelector(".slot:last-child .piece");
      const floater = piece.cloneNode(true);
      floater.style.width = piece.offsetWidth + "px";
      floater.classList.add("floater");
      source.classList.add("dragging");
      document.body.append(floater);
      drag.floater = floater;
    }
    if (!drag.floater) return;
    drag.floater.style.left = e.clientX + "px";
    drag.floater.style.top = e.clientY + "px";
    drag.over?.classList.remove("over");
    drag.over = hitTest(e);
    drag.over?.classList.add("over");
  });

  function endDrag(e) {
    if (!drag || drag.pointer !== e.pointerId) return;
    drag.source.classList.remove("dragging");
    drag.floater?.remove();
    drag.over?.classList.remove("over");
    drag = null;
    if (dragged) {
      const dest = e.type === "pointerup" && hitTest(e);
      drop(dest && position(dest), dest && dest.dataset.side);
    }
  }
  board.addEventListener("pointerup", endDrag);
  board.addEventListener("pointercancel", endDrag);
  board.addEventListener("lostpointercapture", endDrag);
}
