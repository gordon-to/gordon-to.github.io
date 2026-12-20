import {
  canDouble, opponent, pipCount, players, playerName as name, remainingDice,
} from "./game.mjs?v=4";
import { headline } from "./review.js?v=5";

export const $ = selector => document.querySelector(selector);
const icon = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const button = (action, label, symbol, primary = false, disabled = false) =>
  `<button class="action${primary ? " primary" : ""}" data-action="${action}"${disabled ? " disabled" : ""}>` +
  (symbol ? icon(symbol) : "") + label + "</button>";

const pips = [[], [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];
function face(value) {
  if (!value) return '<span class="unknown">?</span>';
  return '<span class="face">' + pips[value].map(n =>
    `<i style="grid-area:${Math.ceil(n / 3)}/${(n - 1) % 3 + 1}"></i>`).join("") + "</span>";
}

function profile(game, side) {
  return `<div class="profile ${side}">
    <span class="piece ${side}"></span>
    <div><strong>${name(side)}</strong>
    <div class="stats">${pipCount(game, side)} pips · ${game.off[side]} off</div></div>
  </div>`;
}

function score(game, side) {
  const other = opponent(side);
  return `<div class="match">
    <span>Game ${String(game.number).padStart(2, "0")}</span>
    <div class="scores"><b class="${side}" aria-label="${name(side)} score">${game.scores[side]}</b>
    <span>–</span><b class="${other}" aria-label="${name(other)} score">${game.scores[other]}</b></div>
  </div>`;
}

function dice(game, side, moves, from, selected, active) {
  if (game.result || game.offered) return "";
  const values = !game.player ? [game.opening[players.indexOf(side)]] :
    game.dice.length ? game.dice : [null, null];
  const left = remainingDice(game);
  const buttons = values.map((value, index) => {
    const color = game.player && game.opening ? players[index] : game.player || side;
    const used = values.length === 4 ? index < game.moves.length : !!game.dice.length && !left.includes(value);
    const enabled = active && (!game.dice.length || (!used &&
      moves.some(m => m.die === value && (!from || from === m.from))));
    const label = game.dice.length || !active ? `${name(color)} die ${value ?? "unrolled"}${used ? ", used" : ""}` :
      game.player ? "Roll both dice" : "Roll " + name(side) + " die";
    return `<button class="die ${color}${used ? " used" : ""}" aria-label="${label}"
      data-die="${value ?? ""}" aria-pressed="${!!selected && selected === value && !used}" ${enabled ? "" : "disabled"}>
      ${face(value)}
    </button>`;
  });
  return `<div class="dice${values.length === 4 ? " doubles" : ""}" role="group" aria-label="Dice">${buttons.join("")}</div>`;
}

function message(game, side, active, moves, from, die) {
  const player = name(game.player);
  if (game.result) {
    const { kind, points } = game.result;
    return [player + " wins!", `${kind} · +${points} ${points === 1 ? "pt" : "pts"}`];
  }
  if (game.offered) return active ?
    [`Double to ${game.cube * 2}?`, `Pass concedes ${game.cube} ${game.cube === 1 ? "point" : "points"}.`] :
    ["Double offered", `Waiting for ${name(opponent(side))}.`];
  if (!game.player) {
    const [blue, violet] = game.opening;
    if (blue && blue === violet) return ["Tie on " + blue, "Both roll again."];
    if (!active) return ["You rolled " + (blue || violet), `Waiting for ${name(opponent(side))}.`];
    const hint = blue || violet ? `${name(opponent(side))} rolled ${blue || violet}.` : "Higher die starts.";
    return ["Roll for first", hint];
  }

  const title = game.opening && !game.moves.length ? player + " starts" : active ? "Your turn" : player + "’s turn";
  if (!game.dice.length) {
    if (!active) return [title, "Waiting for a roll."];
    return [title, canDouble(game) ? "Roll or offer a double." : `${name(game.owner)} owns the cube.`];
  }
  if (!moves.length) {
    if (!game.moves.length) return [title, "No legal moves."];
    return [title, active ? "Confirm or undo." : "Awaiting confirmation."];
  }
  if (!active && game.moves.length) {
    const last = game.moves.at(-1);
    return [title, `${last.from} → ${last.to}${last.hit ? " · hit" : ""}`];
  }
  if (active && from) return [title, "Choose a destination."];
  if (game.bar[game.player]) return [title, "Enter from the bar."];
  if (active && die) return [title, `Move a checker ${die}.`];
  if (game.opening && !game.moves.length) return [title, `${Math.max(...game.dice)} beats ${Math.min(...game.dice)}.`];
  if (game.dice.length === 4) return [title, `Doubles · ${remainingDice(game).length} left`];
  return [title, active ? "Tap a die or checker." : "Playing the roll."];
}

function actions(game, side, active, moves) {
  if (game.result) return button("analysis", "Analysis") + (game.history.length ? button("replay", "Replay") : "") + button("next", "Next game", "restart", true);
  if (!active) return profile(game, opponent(side));
  if (game.offered) return button("pass", "Pass") + button("take", "Take", "check", true);
  if (!game.dice.length) {
    return (canDouble(game) ? button("double", "Double", "cube") : "") +
      button("manual", game.player ? "Set dice" : "Set die", "edit") +
      button("throw", "Roll", "roll", true);
  }
  const pass = !moves.length && !game.moves.length;
  return button("back", "Undo", "undo", false, !game.moves.length) +
    button("confirm", pass ? "Pass turn" : "Confirm", "check", true, !!moves.length);
}

export function drawControls(game, upper, moves, from, die, localSide) {
  for (const side of players) {
    const seat = $("#" + side);
    const other = opponent(side);
    const active = game.player ? (game.offered ? game.player === other : game.player === side) :
      !game.opening[players.indexOf(side)] || game.opening[0] === game.opening[1];
    seat.classList.toggle("upper", side === upper);
    seat.classList.toggle("active", active);
    const remote = localSide && localSide !== side;
    const [title, hint] = message(game, side, active, moves, from, die);
    seat.innerHTML = `<button class="menu-toggle" data-action="menu" aria-label="${name(side)} menu">${icon("menu")}</button>
      ${profile(game, side)}
      ${score(game, side)}
      <div class="turn-copy" role="status"><h2>${remote && active && !game.result ? name(side) + "’s turn" : title}</h2><p>${remote ? "Other device" : hint}</p></div>
      ${game.result ? headline(game, side) : dice(game, side, moves, from, die, active && !remote)}
      <div class="controls">${remote ? button("flip", "Flip board", "rotate") : actions(game, side, active, moves)}</div>`;
  }
}

const dialog = $("dialog");
export function modal(top, title, content, choices = []) {
  dialog.classList.toggle("upper", top);
  $("#dialog-title").textContent = title;
  $("#body").innerHTML = content;
  $("#choices").hidden = !choices.length;
  $("#choices").innerHTML = choices.map(([text], i) =>
    button("choice-" + i, text, "", i === choices.length - 1)).join("");
  choices.forEach(([, action], i) => {
    $("#choices").children[i].onclick = () => {
      dialog.close();
      action?.();
    };
  });
  $(".dismiss").onclick = () => dialog.close();
  dialog.showModal();
  dialog.scrollTop = 0;
}

export function menu(top, muted, handlers) {
  const content = (handlers.new ? button("new", "New game", "restart") : "") +
    button("lan", handlers.new ? "Play on same Wi-Fi" : "Leave Wi-Fi game", "roll") +
    (handlers.replay ? button("replay", "Replay last game") : "") +
    button("flip", "Flip board", "rotate") +
    button("theme", "E-ink light mode", "theme-icon") +
    button("sound", muted ? "Enable sound" : "Mute sound", muted ? "muted" : "sound") +
    button("help", "How to play", "help");
  modal(top, "backgammon", '<nav>' + content + '</nav>');
  const theme = dialog.querySelector('[data-action="theme"]');
  theme.setAttribute("role", "switch");
  theme.setAttribute("aria-label", "E-ink light mode");
  theme.setAttribute("aria-checked", String(document.documentElement.dataset.theme === "light"));
  theme.append(document.documentElement.dataset.theme === "light" ? ": on" : ": off");
  for (const item of dialog.querySelectorAll("nav button")) {
    item.onclick = () => {
      dialog.close();
      handlers[item.dataset.action]();
    };
  }
}

export function chooseDice(game, side, top, use) {
  const opening = !game.player;
  const pair = opening ? [null] : [null, null];
  const rows = pair.map((_, i) => {
    const label = opening ? name(side) : ["First die", "Second die"][i];
    const dice = pips.slice(1).map((_, j) =>
      `<button class="die ${side}" data-value="${j + 1}"
        aria-label="${label}, ${j + 1}" aria-pressed="false">${face(j + 1)}</button>`).join("");
    return `<h3>${label}</h3><div class="picker" data-index="${i}">${dice}</div>`;
  });
  const submit = () => use(pair);
  modal(top, opening ? "Set die" : "Set dice", rows.join(""),
    [["Cancel"], [opening ? "Use die" : "Use dice", submit]]);
  const apply = $("#choices").lastElementChild;
  apply.disabled = true;
  for (const picker of dialog.querySelectorAll(".picker")) {
    picker.onclick = e => {
      const selected = e.target.closest(".die");
      if (!selected) return;
      pair[picker.dataset.index] = Number(selected.dataset.value);
      for (const die of picker.children) die.setAttribute("aria-pressed", String(die === selected));
      apply.disabled = pair.includes(null);
    };
  }
}
