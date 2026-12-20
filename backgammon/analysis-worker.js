import createModule from "./grebe/dist/bgdb-engine.mjs";
import { createEngine } from "./grebe/js/engine.mjs";
import { analyze, newAnalysis } from "./analysis.mjs?v=5";

async function load(path) {
  const response = await fetch("./grebe/" + path);
  if (!response.ok) throw new Error("Could not load " + path);
  return response.arrayBuffer();
}

async function start() {
  const [weights, bearoff, wasmBinary] = await Promise.all([
    load("data/puretd-prob5-512-512-256-256.bin"),
    load("data/bearoff-os6-u16.bin"),
    load("dist/bgdb-engine.wasm"),
  ]);
  return createEngine({ createModule, weights, bearoff, wasmBinary });
}

const report = newAnalysis();
const ready = start();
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
