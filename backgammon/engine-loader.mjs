import createModule from "./grebe/dist/bgdb-engine.mjs";
import { createEngine } from "./grebe/js/engine.mjs";

async function load(path) {
  const response = await fetch("./grebe/" + path);
  if (!response.ok) throw new Error("Could not load " + path);
  return response.arrayBuffer();
}

/** Fetches the Grebe network, bearoff table and WASM binary relative to the worker, and returns a ready engine. */
export async function loadEngine() {
  const [weights, bearoff, wasmBinary] = await Promise.all([
    load("data/puretd-prob5-512-512-256-256.bin"),
    load("data/bearoff-os6-u16.bin"),
    load("dist/bgdb-engine.wasm"),
  ]);
  return createEngine({ createModule, weights, bearoff, wasmBinary });
}
