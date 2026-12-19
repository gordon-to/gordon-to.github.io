import { canDouble, opponent, pipCount, players, remainingDice, roll, rollOpeningDie } from "./game.mjs?v=2";

export const $ = selector => document.querySelector(selector);
export const name = side => side === "white" ? "White" : "Black";
const icon = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const button = (id, label, symbol, primary = false, disabled = false) =>
  `<button class="action${primary ? " primary" : ""}" id="${id}"${disabled ? " disabled" : ""}>` +
  (symbol ? icon(symbol) : "") + label + "</button>";

const pips = [[], [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];
function face(value) {
  return '<span class="face">' + pips[value].map(n =>
    `<i style="grid-area:${Math.ceil(n / 3)}/${(n - 1) % 3 + 1}"></i>`).join("") + "</span>";
}

function showPlayers(game, upper) {
  for (const side of players) {
    const panel = $("#" + side);
    panel.classList.toggle("upper", side === upper);
    panel.classList.toggle("active", side === game.player);
    panel.innerHTML = `<span class="piece ${side}"></span>
      <div><strong>${name(side)}</strong>
      <div class="stats">${pipCount(game, side)} pips <i></i> ${game.off[side]} off</div></div>
      <div class="score">${game.scores[side]}<small>PTS</small></div>`;
  }
}

function showDice(game, moves, from, selected) {
  const rolled = game.dice.length > 0;
  const opening = !game.player || game.opening?.every(Boolean);
  const values = rolled ? game.dice : opening ? game.opening : [null, null];
  const tie = !game.player && values[0] === values[1];
  const left = remainingDice(game);
  const row = $("#dice");
  row.classList.toggle("doubles", values.length > 2);
  row.classList.toggle("opening", !!opening);
  row.innerHTML = values.map((value, index) => {
    const side = opening ? players[index] : game.player;
    const used = values.length === 4 ? index < game.moves.length : rolled && !left.includes(value);
    const allowed = rolled ? !used && moves.some(m => m.die === value && (!from || from === m.from)) : !value || tie;
    const choose = rolled && selected === value && !used;
    const description = opening ? name(side) + " die" : "Die";
    const label = !rolled && allowed ? (opening ? "Roll " + description : "Roll both dice") :
      `${description} ${value}${used ? ", used" : ""}`;
    return `<button class="die ${side}${used ? " used" : ""}" aria-label="${label}"
      data-side="${side}" data-die="${value ?? ""}" aria-pressed="${choose}" ${allowed ? "" : "disabled"}>
      ${value ? face(value) : '<span class="unknown">?</span>'}
      ${opening ? `<span class="die-label">${name(side)}</span>` : ""}
    </button>`;
  }).join("");
  row.hidden = !!game.result || game.offered;
}

function hint(game, moves, from, die) {
  if (game.result) return `${game.result.kind} · +${game.result.points} ${game.result.points === 1 ? "pt" : "pts"}`;
  if (game.offered) return `Double to ${game.cube * 2} points?`;
  if (!game.player) {
    const [white, black] = game.opening;
    if (white && white === black) return "Both players roll again.";
    if (white || black) return `${white ? "White" : "Black"} rolled ${white || black}.`;
    return "One die each. High roll starts.";
  }
  if (!game.dice.length) {
    if (game.owner) return `${name(game.owner)} owns the cube.`;
    return "Roll or offer a double.";
  }
  if (!moves.length) {
    if (game.off[game.player] === 15) return "Confirm to finish the game.";
    if (!game.moves.length) return "No legal moves. Pass the turn.";
    if (remainingDice(game).length) return "No more legal moves.";
    return "All moves played.";
  }
  if (from) return "Tap a highlighted destination.";
  if (game.bar[game.player]) return "Enter from the center bar.";
  if (die) return `Tap a checker to move ${die}.`;
  if (game.opening && !game.moves.length) {
    return `${Math.max(...game.dice)} beats ${Math.min(...game.dice)}. Play both dice.`;
  }
  if (game.dice.length === 4) {
    const left = remainingDice(game).length;
    return `Doubles · ${left} ${left === 1 ? "move" : "moves"} left`;
  }
  return "Tap a die or a checker.";
}

export function drawControls(game, upper, moves, from, die) {
  showPlayers(game, upper);
  showDice(game, moves, from, die);
  $("#game-number").textContent = "Game " + String(game.number).padStart(2, "0");
  const [white, black] = game.opening || [];
  const pending = !game.player && white !== black;
  const next = pending && white ? "Black" : "White";
  const title = $("#title");
  if (game.result) title.textContent = `${name(game.player)} wins!`;
  else if (game.offered) title.textContent = `${name(opponent(game.player))}’s choice`;
  else if (game.player && game.opening) title.textContent = name(game.player) + " starts";
  else if (game.player) title.textContent = name(game.player) + "’s turn";
  else if (pending) title.textContent = next + " to roll";
  else title.textContent = white ? "Tie on " + white : "Roll for first";
  $("#hint").textContent = hint(game, moves, from, die);
  const controls = $("#controls");
  if (game.result) {
    controls.innerHTML = button("next", "Next game", "restart", true);
  } else if (game.offered) {
    controls.innerHTML = button("answer", "Respond to double", "cube", true);
  } else if (!game.dice.length) {
    controls.innerHTML = button("throw", game.player ? "Roll dice" : "Roll for " + next, "roll", true) +
      button("manual", pending ? "Set die" : "Set dice", "edit") +
      (canDouble(game) ? button("double", "Double", "cube") : "");
  } else {
    const pass = !moves.length && !game.moves.length;
    controls.innerHTML = button("confirm", pass ? "Pass turn" : "Confirm turn", "check", true, !!moves.length) +
      button("back", "Undo", "undo", false, !game.moves.length);
  }
}

const dialog = $("dialog");
export function modal(title, content, choices = [], canClose = true) {
  $("#dialog-title").textContent = title;
  $("#body").innerHTML = content;
  $(".dismiss").hidden = !canClose;
  $("#choices").hidden = !choices.length;
  $("#choices").innerHTML = choices.map(([text], i) =>
    button("choice-" + i, text, "", i === choices.length - 1)).join("");
  choices.forEach(([, action], i) => {
    $("#choice-" + i).onclick = () => {
      dialog.close();
      action?.();
    };
  });
  dialog.oncancel = e => { if (!canClose) e.preventDefault(); };
  $(".dismiss").onclick = () => dialog.close();
  dialog.showModal();
  dialog.scrollTop = 0;
}

export function chooseDice(game, use) {
  const pending = !game.player && game.opening[0] !== game.opening[1];
  const pair = pending ? [...game.opening] : [null, null];
  const missing = pair.indexOf(null);
  const rows = players.map((side, i) => {
    if (pair[i]) return "";
    const label = game.player ? ["First die", "Second die"][i] : name(side);
    const dice = pips.slice(1).map((_, j) =>
      `<button class="die ${game.player || side}" data-value="${j + 1}"
        aria-label="${label}, ${j + 1}" aria-pressed="false">${face(j + 1)}</button>`).join("");
    return `<h3>${label}</h3><div class="picker" data-index="${i}">${dice}</div>`;
  });
  const submit = () => use(pending ? rollOpeningDie(game, players[missing], pair[missing]) : roll(game, pair));
  modal(pending ? "Set die" : "Set dice", rows.join("") + '<p id="error" role="status"></p>',
    [["Cancel"], [pending ? "Use die" : "Use dice", submit]]);
  const apply = $("#choice-1");
  apply.disabled = true;
  for (const picker of dialog.querySelectorAll(".picker")) {
    picker.onclick = e => {
      const selected = e.target.closest(".die");
      if (!selected) return;
      pair[picker.dataset.index] = Number(selected.dataset.value);
      for (const die of picker.children) die.setAttribute("aria-pressed", String(die === selected));
      const tie = !game.player && pair[0] === pair[1];
      $("#error").textContent = tie ? "Opening tie. Roll both dice again." : "";
      apply.disabled = (tie && !pending) || pair.includes(null);
    };
  }
}
