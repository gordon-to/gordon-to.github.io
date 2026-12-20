import assert from "node:assert/strict";
import test from "node:test";
import { joinLink, readOffer } from "../backgammon/join-link.mjs";

const game = "https://example.org/games/backgammon/";
const offer = "bg1oz_ab-C0";

test("a phone camera join link carries the offer only in the fragment", () => {
  const link = new URL(joinLink(game + "?old=1#previous", offer));
  assert.equal(link.hash, "#join=" + offer);
  assert.equal(link.search, "");
  link.hash = "";
  assert.equal(link.href, game);
});

test("the in-game scanner accepts its own invite URL and legacy raw offers", () => {
  assert.equal(readOffer(joinLink(game, offer), game + "index.html"), offer);
  assert.equal(readOffer(offer, game), offer);
  assert.throws(() => readOffer(joinLink("https://elsewhere.example/", offer), game), /join link/);
  assert.throws(() => readOffer(joinLink(game + "wrong-page", offer), game), /join link/);
  assert.throws(() => readOffer(game, game), /join link/);
});
