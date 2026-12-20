import { applyAction } from "./turn-action.mjs?v=1";

export function connectedGame(side, { read, update, send }) {
  let pending = false;
  let revision = 0;
  const host = side === "white";
  function commit(actor, action) {
    const game = read();
    const next = applyAction(game, actor, action);
    if (next === game) return false;
    send({ type: "commit", actor, action, revision: ++revision });
    update(next);
    return true;
  }
  return {
    act(action) {
      if (host) return commit(side, action);
      if (pending || applyAction(read(), side, action) === read()) return false;
      pending = true;
      send({ type: "request", action, revision });
      return true;
    },
    receive(message) {
      if (!message || typeof message !== "object") return;
      if (host && message.type === "request") {
        const game = read();
        const crossedOpeningRolls = !game.player && game.opening[0] && !game.opening[1] &&
          message.action?.type === "roll" && message.revision === revision - 1;
        if ((message.revision === revision || crossedOpeningRolls) && commit("black", message.action)) return;
        send({ type: "rejected" });
      } else if (!host && message.type === "rejected") {
        pending = false;
      } else if (!host && message.type === "commit") {
        if (message.revision !== revision + 1) throw new Error("Game updates arrived out of order");
        const next = applyAction(read(), message.actor, message.action);
        if (next === read()) throw new Error("Game update does not match the board");
        revision++;
        if (message.actor === side) pending = false;
        update(next);
      }
    },
  };
}
