export const players = ["white", "black"];
export const playerName = side => side === "white" ? "Blue" : "Violet";
export const opponent = player => player === "white" ? "black" : "white";
export const color = player => player === "white" ? 1 : -1;

const emptyCounts = () => ({ white: 0, black: 0 });
const distance = (player, point) => player === "white" ? point : 25 - point;

export function newGame(previous) {
  // Point numbers run from 1 to 24. White counts down, black counts up.
  const points = Array(25).fill(0);
  for (const [point, count] of [[24, 2], [13, 5], [8, 3], [6, 5]]) {
    points[point] = count;
    points[25 - point] = -count;
  }
  return {
    points, bar: emptyCounts(), off: emptyCounts(),
    player: null, opening: [null, null], dice: [], moves: [], history: [],
    cube: 1, owner: null, offered: false, result: null,
    number: previous ? previous.number + 1 : 1,
    scores: previous ? previous.scores : emptyCounts(),
  };
}

export function pipCount(game, player) {
  let pips = 25 * game.bar[player];
  game.points.forEach((count, point) => {
    if (count * color(player) > 0) pips += Math.abs(count) * distance(player, point);
  });
  return pips;
}

const isDie = n => Number.isInteger(n) && n >= 1 && n <= 6;

export function rollOpeningDie(game, player, value) {
  if (game.player || !players.includes(player) || !isDie(value)) return game;
  const pair = [...game.opening];
  if (pair[0] === pair[1]) pair.fill(null);
  const index = players.indexOf(player);
  if (pair[index]) return game;
  pair[index] = value;
  if (pair.every(isDie) && pair[0] !== pair[1]) return roll(game, pair);
  return { ...game, opening: pair };
}

export function roll(game, dice) {
  if (game.dice.length || game.offered || game.result) return game;
  if (dice.length !== 2 || !dice.every(isDie)) return game;
  const [white, black] = dice;
  if (!game.player) {
    if (white === black) return game;
    const [first, second] = game.opening;
    if (first !== second && ((first && white !== first) || (second && black !== second))) return game;
    return { ...game, opening: [...dice], player: white > black ? "white" : "black", dice: [...dice] };
  }
  return { ...game, dice: white === black ? [...dice, ...dice] : [...dice] };
}

export function remainingDice({ dice, moves }) {
  const left = [...dice];
  for (const { die } of moves) left.splice(left.indexOf(die), 1);
  return left;
}

function candidates({ points, bar, player }, dice) {
  const sign = color(player);
  const sources = [];
  let farthest = 0;
  if (bar[player]) {
    sources.push("bar");
  } else {
    points.forEach((count, point) => {
      if (sign * count <= 0) return;
      sources.push(point);
      farthest = Math.max(farthest, distance(player, point));
    });
  }

  const moves = [];
  for (const die of new Set(dice)) {
    for (const from of sources) {
      const start = from === "bar" ? (sign === 1 ? 25 : 0) : from;
      const to = start - sign * die;
      if (to >= 1 && to <= 24) {
        const count = sign * points[to];
        if (count >= -1) moves.push({ from, to, die, hit: count === -1 });
      } else if (farthest <= 6 && (distance(player, from) === die || distance(player, from) === farthest)) {
        moves.push({ from, to: "off", die, hit: false });
      }
    }
  }
  return moves;
}

function apply(game, move, direction = 1) {
  const { from, to, hit } = move;
  const player = game.player;
  const sign = color(player);
  const points = [...game.points];
  const bar = { ...game.bar };
  const off = { ...game.off };

  if (from === "bar") bar[player] -= direction;
  else points[from] -= sign * direction;
  if (to === "off") off[player] += direction;
  else points[to] += sign * direction * (hit ? 2 : 1);
  if (hit) bar[opponent(player)] += direction;

  const moves = direction === 1 ? [...game.moves, move] : game.moves.slice(0, -1);
  return { ...game, points, bar, off, moves };
}

function maxPlays(game) {
  const dice = remainingDice(game);
  if (!dice.length) return 0;
  let best = 0;
  for (const move of candidates(game, dice)) {
    best = Math.max(best, 1 + maxPlays(apply(game, move)));
    if (best === dice.length) break;
  }
  return best;
}

export function legalMoves(game) {
  if (game.result || game.offered || !game.dice.length) return [];
  const dice = remainingDice(game);
  const choices = candidates(game, dice);
  if (dice.length <= 1 || choices.length <= 1) return choices;

  // Only offer branches that leave the maximum possible number of dice playable.
  const depths = choices.map(move => maxPlays(apply(game, move)));
  const best = Math.max(...depths);
  if (best === 0) {
    const highest = Math.max(...choices.map(move => move.die));
    return choices.filter(move => move.die === highest);
  }
  return choices.filter((_, i) => depths[i] === best);
}

export function play(game, { from, to, die }) {
  const move = legalMoves(game).find(m => m.from === from && m.to === to && m.die === die);
  return move ? apply(game, move) : game;
}

export function undo(game) {
  if (game.result || !game.moves.length) return game;
  return apply(game, game.moves[game.moves.length - 1], -1);
}

function finish(game, kind, multiplier) {
  const winner = game.player;
  const points = multiplier * game.cube;
  const scores = { ...game.scores, [winner]: game.scores[winner] + points };
  return { ...game, offered: false, result: { winner, kind, points }, scores };
}

function record(game, response = null) {
  const { points, bar, player, owner, cube } = game.moves.reduce(undo, game);
  const entry = { points, bar, player, owner, cube };
  if (response) entry.response = response;
  else {
    entry.opening = !!game.opening;
    entry.dice = game.dice.slice(0, 2);
    entry.moves = game.moves.map(({ from, to }) => [from, to]);
    entry.played = { points: game.points, bar: game.bar };
  }
  return { ...game, history: [...game.history, entry] };
}

export function confirmTurn(game) {
  if (game.result || !game.dice.length || legalMoves(game).length) return game;
  game = record(game);
  if (game.off[game.player] < 15) {
    return { ...game, player: opponent(game.player), opening: null, dice: [], moves: [] };
  }
  const loser = opponent(game.player);
  if (game.off[loser]) return finish(game, "Single", 1);
  const trapped = game.points.some((count, point) =>
    count * color(loser) > 0 && distance(game.player, point) <= 6);
  if (game.bar[loser] || trapped) return finish(game, "Backgammon", 3);
  return finish(game, "Gammon", 2);
}

export function canDouble(game) {
  return !!game.player && !game.result && !game.offered && !game.dice.length &&
    (!game.owner || game.owner === game.player);
}

export function offerDouble(game) {
  return canDouble(game) ? { ...game, offered: true } : game;
}

export function answerDouble(game, take) {
  if (!game.offered) return game;
  game = record(game, take ? "take" : "pass");
  if (!take) return finish(game, "Double declined", 1);
  return { ...game, offered: false, cube: game.cube * 2, owner: opponent(game.player) };
}
