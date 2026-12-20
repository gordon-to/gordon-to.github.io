import { loadEngine } from "./engine-loader.mjs?v=1";
import { analyze, newAnalysis } from "./analysis.mjs?v=5";

const report = newAnalysis();
const ready = loadEngine();
self.onmessage = async ({ data }) => {
  try {
    const engine = await ready;
    for (const entry of data) {
      analyze(engine, report, entry);
      self.postMessage(report);
    }
  } catch (error) {
    console.error(error);
    self.postMessage(null);
  }
};
