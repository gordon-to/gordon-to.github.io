import { answerDouble, confirmTurn, newGame, offerDouble, opponent, play, roll, rollOpeningDie, undo } from "./game.mjs?v=8";

export function applyAction(game, side, action) {
  if (!action || (side !== "white" && side !== "black")) return game;
  if (action.type === "next") return game.result ? newGame(game) : game;
  if (game.result) return game;
  if (!game.player) return action.type === "roll" && action.dice?.length === 1
    ? rollOpeningDie(game, side, action.dice[0]) : game;
  if (game.offered) return side === opponent(game.player) && ["take", "pass"].includes(action.type)
    ? answerDouble(game, action.type === "take") : game;
  if (side !== game.player) return game;
  switch (action.type) {
    case "roll": return Array.isArray(action.dice) ? roll(game, action.dice) : game;
    case "move": return play(game, action);
    case "back": return undo(game);
    case "confirm": return confirmTurn(game);
    case "double": return offerDouble(game);
    default: return game;
  }
}
