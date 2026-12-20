import { loadEngine } from "./engine-loader.mjs?v=1";
import { evaluateReplay } from "./analysis.mjs?v=7";

const ready = loadEngine();
self.onmessage = async ({ data: { id, entry } }) => {
  try {
    const engine = await ready;
    self.postMessage({ id, evaluation: evaluateReplay(engine, entry) });
  } catch (error) {
    console.error(error);
    self.postMessage({ id, error: true });
  }
};
