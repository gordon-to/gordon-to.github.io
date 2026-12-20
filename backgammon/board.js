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

const arrows = document.createElementNS("http://www.w3.org/2000/svg", "svg");
arrows.id = "arrows";
arrows.setAttribute("aria-hidden", "true");
arrows.setAttribute("preserveAspectRatio", "none");
board.append(arrows);

function center(node) {
  let x = node.offsetWidth / 2;
  let y = node.offsetHeight / 2;
  while (node !== board) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent;
    x += node.clientLeft;
    y += node.clientTop;
  }
  return [x, y];
}

function slotCenter(spot, pieces, index, size) {
  if (spot.dataset.spot === "off") return center(spot);
  if (pieces[index]) return center(pieces[index]);
  const [x, y] = center(spot);
  const depth = Math.min((index + .5) * size, spot.offsetHeight - size / 2);
  const inward = spot.classList.contains("top") ? 1 : -1;
  return [x, y + inward * (depth - spot.offsetHeight / 2)];
}

function arrowPaths([x1, y1], [x2, y2], shift, size) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  const head = Math.min(size * .36, length / 2);
  const at = (along, across) => [x1 + ux * along - uy * (shift + across), y1 + uy * along + ux * (shift + across)]
    .map(n => n.toFixed(1)).join(" ");
  return [
    `M${at(0, 0)}L${at(length - head, 0)}`,
    `M${at(length, 0)}L${at(length - head, head * .5)}L${at(length - head, -head * .5)}Z`,
  ];
}

/**
 * Draws move arrows over the board for one player. Each set is
 * `{ kind, moves }`, where `kind` names the CSS class that colors the set and
 * `moves` lists checker steps as `[from, to]`. If two sets are given, the
 * arrows of each set shift sideways so shared steps stay visible. To clear the
 * arrows, pass no sets.
 */
export function drawArrows(player, sets = []) {
  const size = board.querySelector(".piece")?.offsetWidth || board.offsetWidth / 16;
  const width = size * .1;
  const find = id => board.querySelector(typeof id === "number" ?
    `.point[data-spot="${id}"]` : `[data-spot="${id}"][data-side="${player}"]`);
  const halos = [];
  const inks = [];
  sets.forEach(({ kind, moves }, lane) => {
    const shift = sets.length > 1 ? (lane ? 1 : -1) * size * .15 : 0;
    const dash = kind === "best" ? ` stroke-dasharray="${(width * 1.7).toFixed(1)} ${(width * 1.9).toFixed(1)}"` : "";
    const held = new Map();
    const stack = spot => {
      const pieces = spot.dataset.side === player ? spot.querySelectorAll(".piece") : [];
      if (!held.has(spot)) held.set(spot, pieces.length);
      return pieces;
    };
    for (const [from, to] of moves) {
      const source = find(from);
      const target = find(to);
      if (!source || !target) continue;
      const leaving = stack(source);
      const arriving = stack(target);
      const top = held.get(source) - 1;
      held.set(source, top);
      const landing = held.get(target);
      held.set(target, landing + 1);
      const [shaft, head] = arrowPaths(
        slotCenter(source, leaving, Math.max(0, top), size), slotCenter(target, arriving, landing, size), shift, size);
      halos.push(`<path d="${shaft}" stroke-width="${(width * 2).toFixed(1)}"/><path class="head" d="${head}" stroke-width="${width.toFixed(1)}"/>`);
      inks.push(`<g class="${kind}"><path d="${shaft}" stroke-width="${width.toFixed(1)}"${dash}/><path class="head" d="${head}" stroke-width="${(width * .4).toFixed(1)}"/></g>`);
    }
  });
  arrows.setAttribute("viewBox", `0 0 ${board.offsetWidth} ${board.offsetHeight}`);
  arrows.innerHTML = halos.length ? `<g class="halo">${halos.join("")}</g>${inks.join("")}` : "";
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
