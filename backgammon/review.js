import { opponent, players, playerName } from "./game.mjs?v=4";

let worker;
let queued = 0;
let report;
let failed = false;

export function trackRound(history, refresh) {
  if (!history.length) {
    worker?.terminate();
    worker = report = null;
    queued = 0;
    failed = false;
    return;
  }
  if (queued >= history.length) return;
  const fail = () => {
    worker?.terminate();
    worker = report = null;
    queued = 0;
    failed = true;
    refresh();
  };
  try {
    if (!worker) {
      worker = new Worker(new URL("./analysis-worker.js?v=5", import.meta.url), { type: "module" });
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        if (!data) return fail();
        report = data;
        refresh();
      };
      if (failed) {
        failed = false;
        refresh();
      }
    }
    worker.postMessage(history.slice(queued));
    queued = history.length;
  } catch {
    fail();
  }
}

const signed = value => {
  const rounded = Number(value.toFixed(3));
  return (rounded > 0 ? "+" : "") + rounded.toFixed(3);
};
const luck = s => s.rolls ? signed(s.luck) : "—";
const decisions = s => s.checker.count + s.cube.count;
const pr = ({ count, loss }) => count ? (500 * loss / count).toFixed(2) : "—";
const overall = s => pr({ count: decisions(s), loss: s.checker.loss + s.cube.loss });
const ready = game => report?.processed === game.history.length;
const dice = pair => pair.map(Number).join("–");

export function headline(game, side) {
  if (!game.history.length) return "";
  if (!ready(game)) return `<div class="recap">${failed ? "Unavailable" : "Analyzing…"}</div>`;
  const stats = report[side];
  return `<div class="recap">
    <span>Luck<b>${luck(stats)}</b></span>
    <span>PR<b>${overall(stats)}</b></span>
  </div>`;
}

function row(label, value) {
  return `<tr><th scope="row">${label}</th>${players.map(side =>
    `<td class="${side}">${value(report[side])}</td>`).join("")}</tr>`;
}

function highlight(side) {
  const { miss } = report[side];
  if (!miss) return "";
  const roll = miss.dice ? " · " + dice(miss.dice) : "";
  return `<div class="miss ${side}">
    <div><strong>${playerName(side)}</strong> · Turn ${miss.turn}${roll}</div>
    <b>−${miss.loss.toFixed(3)}</b>
    <div class="alternative">${miss.played} <span>→</span> ${miss.best}</div>
  </div>`;
}

function doublingReview(doubles) {
  if (!doubles.length) return "<h3>Doubling decisions</h3><p>No doubles were offered in the recorded turns.</p>";
  const items = doubles.map(({ turn, player, cube, response, win, verdict, offerGain, takeGain }) => {
    const doubler = playerName(player);
    const responder = playerName(opponent(player));
    const took = response === "take";
    const timing = Math.abs(offerGain) < .0005 ? "Doubling and rolling were equally good."
      : offerGain > 0 ? "Good time to double."
      : verdict === "too-good" ? "Too good to double: playing on was worth more than a pass."
      : "Too early to double: rolling was better.";
    const reply = Math.abs(takeGain) < .0005 ? "Taking and passing were equally good."
      : (takeGain > 0) === took ? `Correct ${response}.`
      : `${took ? "Passing" : "Taking"} was better.`;
    return `<li><strong>Turn ${turn} · Cube ${Number(cube)} → ${cube * 2}</strong>
      <p>${doubler} offered · <b>${(win * 100).toFixed(1)}%</b> to win. ${timing}</p>
      <p>${responder} ${took ? "took" : "passed"} · <b>${((1 - win) * 100).toFixed(1)}%</b> to win. ${reply}</p></li>`;
  }).join("");
  return `<h3>Doubling decisions</h3>
    <p>Odds estimate who would win if play continued. Advice weighs the points at stake, assuming the opponent makes their best reply.</p>
    <ol class="cube-review">${items}</ol>`;
}

export function reportBody(game) {
  if (!game.history.length) return "<p>This game finished before analysis was available. The next game will include a full report.</p>";
  if (failed) return `<p>Couldn’t load the analysis. Check your connection and try again.</p>
    <button class="action" data-retry>Retry analysis</button>`;
  if (!ready(game)) return `<p>Analyzing on this device… ${report?.processed ?? 0} / ${game.history.length}</p>`;
  const misses = players.map(highlight).join("");
  return `${game.partial ? "<p>Partial results from the turns recorded since the update.</p>" : ""}
    <table>
      <thead><tr><th scope="col">Game ${game.number}</th>
      ${players.map(side => `<th scope="col" class="${side}">${playerName(side)}</th>`).join("")}</tr></thead>
      <tbody>
        ${row("Dice luck", luck)}
        ${row("Overall PR", overall)}
        ${row("Checker PR", s => pr(s.checker))}
        ${row("Cube PR", s => pr(s.cube))}
        ${row("Decisions", decisions)}
        ${row("Rolls", s => s.rolls)}
        ${row("Biggest swing", s => s.swing ? dice(s.swing.dice) + " " + signed(s.swing.luck) : "—")}
      </tbody>
    </table>
    ${doublingReview(report.doubles)}
    ${misses ? `<h3>Costliest decisions <small>Played → Best</small></h3>${misses}` : ""}
    <div class="explain">
      <p><b>Luck</b> adds up how much each roll helped or hurt compared with the average roll in that position.</p>
      <p><b>Performance rating (PR)</b> is 500 × average equity lost per decision. Lower is better. Forced plays and obvious no-doubles are excluded.</p>
      <small>Estimates from <a href="https://backgammondb.com/grebe" target="_blank" rel="noopener">Grebe by BackgammonDB</a> · — means no data</small>
    </div>`;
}
