import { color, opponent } from "./game.mjs?v=4";
import { cubeOfferObviousness } from "./grebe/js/lib/parsers/constants.js";

const totals = () => ({ loss: 0, count: 0 });
const playerStats = () => ({ rolls: 0, luck: 0, checker: totals(), cube: totals() });

export function newAnalysis() {
  return { white: playerStats(), black: playerStats(), doubles: [], processed: 0 };
}

function position({ points, bar, owner, cube }, player) {
  const sign = color(player);
  const me = Array(25).fill(0);
  const opp = Array(25).fill(0);
  for (let i = 1; i <= 24; i++) {
    const n = sign * points[sign === 1 ? i : 25 - i];
    if (n > 0) me[i] = n;
    if (n < 0) opp[i] = -n;
  }
  return {
    me, opp, meBar: bar[player], oppBar: bar[opponent(player)],
    cubeOwner: !owner ? 0 : owner === player ? 1 : -1,
    cubeValue: cube, cubeEfficiency: .76,
  };
}

// Grebe identifies equivalent plays by the final board in the mover's orientation.
function successor({ points, bar }, player) {
  const slots = [-bar.black, ...points.slice(1), bar.white];
  if (player === "black") slots.reverse();
  return slots.map(n => {
    const count = n * color(player);
    return count === 0 ? "-" : String.fromCharCode(count > 0 ? 64 + count : 96 - count);
  }).join("");
}

function rollLuck(engine, entry, pos) {
  const high = Math.max(...entry.dice);
  const low = Math.min(...entry.dice);
  let pass, actual, sum = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= a; b++) {
      if (entry.opening && a === b) continue;
      const best = engine.bestPlay0Pos(pos, [a, b]);
      if (!best && pass === undefined) {
        const p = engine.eval0Pos(position(entry, opponent(entry.player)));
        pass = 1 - 2 * p.win - p.winGammon - p.winBackgammon + p.loseGammon + p.loseBackgammon;
      }
      const value = best?.cubelessEquity ?? pass;
      sum += value * (a === b ? 1 : 2);
      if (a === high && b === low) actual = value;
    }
  }
  return actual - sum / (entry.opening ? 30 : 36);
}

function decision(stats, type, loss, turn, played, best, dice) {
  stats[type].loss += loss;
  stats[type].count++;
  if (loss > (stats.miss?.loss ?? .0005)) stats.miss = { loss, turn, played, best, dice };
}

function rateCube(engine, entry, pos, report, turn) {
  const stats = report[entry.player];
  const race = !pos.meBar && !pos.oppBar && pos.me.findLastIndex(Boolean) < pos.opp.findIndex(Boolean);
  const bearoff = race && (!pos.me.slice(7).some(Boolean) || !pos.opp.slice(1, 19).some(Boolean));
  engine.setOptions({ cube: bearoff ? 2 : 3, bearoffTs: 0 });
  const result = engine.evalCubePos({ ...pos, cubeEfficiency: bearoff ? .70 : .66 }, 2);
  if (!result) return;
  const { noDouble, doubleTake, doublePass } = result.equities;
  const doubled = Math.min(doubleTake, doublePass);
  if (entry.response) {
    decision(stats, "cube", Math.max(0, noDouble - doubled), turn, "Double", "Roll");
    const took = entry.response === "take";
    decision(report[opponent(entry.player)], "cube", (took ? doubleTake : doublePass) - doubled,
      turn, took ? "Take" : "Pass", took ? "Pass" : "Take");
    report.doubles.push({
      turn, player: entry.player, cube: entry.cube, response: entry.response,
      win: result.probabilities.win, verdict: result.verdict,
      offerGain: doubled - noDouble, takeGain: doublePass - doubleTake,
    });
  } else {
    const loss = Math.max(0, doubled - noDouble);
    if (!cubeOfferObviousness({ ...result.equities, doubled: false, errorEquity: loss }).obvious) {
      decision(stats, "cube", loss, turn, "Roll", "Double");
    }
  }
}

function notation(move, side) {
  const point = n => n === 25 ? "bar" : n === 0 ? "off" : side === "white" ? n : 25 - n;
  return move.map(([from, to]) => point(from) + "/" + point(to)).join(" ");
}

export function analyze(engine, report, entry) {
  const { player, dice, opening, response } = entry;
  const stats = report[player];
  const other = report[opponent(player)];
  const turn = stats.rolls + other.rolls + 1;
  const pos = position(entry, player);
  if (!opening && pos.cubeOwner !== -1) rateCube(engine, entry, pos, report, turn);
  if (!response) {
    engine.setOptions({ bearoffTs: 0 });
    const luck = rollLuck(engine, entry, pos);
    stats.luck += luck;
    stats.rolls++;
    if (!stats.swing || Math.abs(luck) > Math.abs(stats.swing.luck)) stats.swing = { turn, dice, luck };

    const { candidates } = engine.evalCheckerPos(pos, dice, 1);
    if (candidates.length > 1) {
      const key = successor(entry.played, player);
      const rank = candidates.findIndex(p => p.successor === key);
      if (rank < 0) throw new Error("Confirmed play missing from analysis");
      let played = candidates[rank];
      // Plays outside the shortlist only have a static score until explicitly searched.
      if (played.evalPly === 0) {
        played = engine.evalCheckerPartPos(pos, dice, 1, rank, rank + 1).candidates[rank];
      }
      const best = candidates[0];
      decision(stats, "checker", Math.max(0, best.cubefulEquity - played.cubefulEquity),
        turn, notation(played.move, player), notation(best.move, player), dice);
    }
  }
  report.processed++;
}
