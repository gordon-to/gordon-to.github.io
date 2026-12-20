export function joinLink(page, offer) {
  const url = new URL(page);
  url.search = "";
  url.hash = `join=${offer}`;
  return url.href;
}

export function readOffer(text, page) {
  if (!/^https?:/i.test(text)) return text;
  const url = new URL(text);
  const here = new URL(page);
  const path = u => u.pathname.replace(/(?:\/index\.html|\/)$/, "");
  if (url.origin !== here.origin || path(url) !== path(here) || !url.hash.startsWith("#join=")) {
    throw new Error("Use a join link from this backgammon game.");
  }
  return url.hash.slice(6);
}
