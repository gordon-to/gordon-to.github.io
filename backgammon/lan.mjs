const PREFIX = "bg1";
const TYPES = { offer: "o", answer: "a" };
const MAX_SDP_BYTES = 8192;
const MAX_PAYLOAD_CHARS = 2900;
const MAX_INPUT_CHARS = 4096;
const MAX_MESSAGE_CHARS = 65536;
const DECODE_TIMEOUT_MS = 2000;
const CHANNEL_LABEL = "backgammon";

const utf8 = new TextEncoder();
const base64url = /^[A-Za-z0-9_-]*$/;
const candidateLine = /^a=candidate:\S+ \d+ \S+ \d+ (\S+) \d+ typ (\S+)/;

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
  if (!base64url.test(text) || text.length % 4 === 1) throw new Error("invalid code");
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("compression is not supported");
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_SDP_BYTES) throw new Error("code is too large");
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

function withTimeout(promise, ms, message) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

function hostOnly(sdp) {
  return sdp.split(/\r?\n/).filter(line => {
    if (!line) return false;
    return !line.startsWith("a=candidate:") || candidateLine.exec(line)?.[2] === "host";
  });
}

function candidates(lines) {
  return lines.filter(line => line.startsWith("a=candidate:"));
}

async function encodeLines(type, lines) {
  const raw = utf8.encode(lines.join("\r\n") + "\r\n");
  let mode = "r";
  let body = raw;
  if (typeof CompressionStream !== "undefined") {
    const packed = await deflate(raw);
    if (packed.length < raw.length) {
      mode = "z";
      body = packed;
    }
  }
  return PREFIX + TYPES[type] + mode + toBase64Url(body);
}

/**
 * Encodes a local session description as one compact string that fits a
 * single QR code.
 *
 * Non-host candidates are dropped. If the result exceeds the QR capacity,
 * IPv6 and then trailing candidates are removed until it fits.
 *
 * @param {"offer" | "answer"} type
 * @param {string} sdp
 * @returns {Promise<string>}
 */
export async function encodeSignal(type, sdp, reservedChars = 0) {
  if (!(type in TYPES)) throw new Error("unknown signal type");
  if (typeof sdp !== "string" || !sdp.startsWith("v=0")) throw new Error("invalid session description");
  let lines = hostOnly(sdp);
  const found = candidates(lines);
  if (!found.length) throw new Error("no host candidates");
  const ranked = [...found].sort((a, b) => (candidateLine.exec(a)?.[1].includes(":") ? 1 : 0) - (candidateLine.exec(b)?.[1].includes(":") ? 1 : 0));
  let keep = ranked;
  for (;;) {
    const kept = new Set(keep);
    lines = hostOnly(sdp).filter(line => !line.startsWith("a=candidate:") || kept.has(line));
    const text = utf8.encode(lines.join("\r\n")).length < MAX_SDP_BYTES - 2 ? await encodeLines(type, lines) : "";
    if (text && text.length + reservedChars <= MAX_PAYLOAD_CHARS) return text;
    if (keep.length <= 1) throw new Error("session description is too large for one QR code");
    keep = keep.slice(0, -1);
  }
}

/**
 * Decodes a string produced by {@link encodeSignal}.
 *
 * Rejects input that is oversized, malformed, of the wrong type, expands
 * beyond the size limit, or carries no host candidates. Non-host candidates
 * are removed from the returned description.
 *
 * @param {"offer" | "answer"} type
 * @param {string} text
 * @returns {Promise<string>}
 */
export async function decodeSignal(type, text) {
  if (!(type in TYPES)) throw new Error("unknown signal type");
  if (typeof text !== "string") throw new Error("invalid code");
  const code = text.trim();
  if (code.length > MAX_INPUT_CHARS) throw new Error("code is too large");
  if (!code.startsWith(PREFIX)) throw new Error("not a backgammon code");
  if (code[PREFIX.length] !== TYPES[type]) throw new Error(`expected a ${type} code`);
  const mode = code[PREFIX.length + 1];
  if (mode !== "r" && mode !== "z") throw new Error("invalid code");
  const bytes = fromBase64Url(code.slice(PREFIX.length + 2));
  const raw = mode === "z"
    ? await withTimeout(inflate(bytes), DECODE_TIMEOUT_MS, "code could not be decoded")
    : bytes;
  if (raw.length > MAX_SDP_BYTES) throw new Error("code is too large");
  let sdp;
  try {
    sdp = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    throw new Error("invalid code");
  }
  const lines = hostOnly(sdp);
  if (lines[0] !== "v=0" || !lines.some(line => line.startsWith("m=application"))
    || !lines.some(line => line.startsWith("a=ice-ufrag:"))
    || !lines.some(line => line.startsWith("a=fingerprint:"))) {
    throw new Error("invalid session description");
  }
  if (!candidates(lines).length) throw new Error("no host candidates");
  return lines.join("\r\n") + "\r\n";
}

/**
 * Creates a serverless LAN peer that pairs two devices by exchanging two
 * QR-sized strings. No STUN or TURN server is configured, so only host
 * candidates are gathered and accepted.
 *
 * Call `offer()` on one device and `answer(offerText)` on the other, then
 * pass the result of `answer()` to `accept()` on the first device. Methods
 * that reject (invalid input, gathering failure) do not call `onClose`.
 * After pairing starts, `onClose(reason)` fires once with "timeout",
 * "failed", "disconnected" or "remote closed". A local `close()` is silent.
 *
 * @param {object} handlers
 * @param {() => void} [handlers.onOpen] Called when the channel opens.
 * @param {(message: object) => void} [handlers.onMessage] Called with each parsed JSON object.
 * @param {(reason: string) => void} [handlers.onClose] Called once when the connection fails or the remote leaves.
 * @param {object} [options]
 * @param {typeof RTCPeerConnection} [options.RTCPeerConnection] Constructor override, for tests.
 * @param {number} [options.gatherTimeout] Milliseconds to wait for candidate gathering. Default 4000.
 * @param {number} [options.connectTimeout] Milliseconds from signal creation until the channel opens. Default 120000.
 * @param {number} [options.disconnectGrace] Milliseconds a "disconnected" state may last before closing. Default 5000.
 */
export function createLanPeer({ onOpen, onMessage, onClose, ...options } = {}) {
  const {
    gatherTimeout = 4000,
    connectTimeout = 120000,
    disconnectGrace = 5000,
  } = options;
  const Peer = options.RTCPeerConnection ?? globalThis.RTCPeerConnection;
  const life = new AbortController();
  let pc = null;
  let channel = null;
  let state = "idle";
  let connectTimer = null;
  let graceTimer = null;

  const closed = () => state === "closed";

  function teardown() {
    state = "closed";
    clearTimeout(connectTimer);
    clearTimeout(graceTimer);
    life.abort();
    try { channel?.close(); } catch {}
    try { pc?.close(); } catch {}
  }

  function fail(reason) {
    if (closed()) return;
    teardown();
    onClose?.(reason);
  }

  function ensureAlive() {
    if (closed()) throw new Error("peer is closed");
  }

  function start() {
    if (!Peer) throw new Error("WebRTC is not supported");
    pc = new Peer({ iceServers: [], bundlePolicy: "max-bundle", iceCandidatePoolSize: 0 });
    const onState = () => {
      const current = pc.connectionState || pc.iceConnectionState;
      if (current === "failed") fail("failed");
      else if (current === "disconnected") graceTimer ??= setTimeout(() => fail("disconnected"), disconnectGrace);
      else if (graceTimer) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }
    };
    pc.addEventListener("connectionstatechange", onState);
    pc.addEventListener("iceconnectionstatechange", onState);
  }

  function wire(next) {
    channel = next;
    const opened = () => {
      if (state === "open" || closed()) return;
      clearTimeout(connectTimer);
      state = "open";
      onOpen?.();
    };
    channel.addEventListener("open", opened);
    channel.addEventListener("message", event => {
      if (state !== "open" || typeof event.data !== "string" || event.data.length > MAX_MESSAGE_CHARS) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message && typeof message === "object") onMessage?.(message);
    });
    channel.addEventListener("close", () => fail("remote closed"));
    if (channel.readyState === "open") opened();
  }

  function gathered() {
    return new Promise((resolve, reject) => {
      const { signal } = life;
      const finish = result => {
        clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", check);
        pc.removeEventListener("icecandidate", onCandidate);
        signal.removeEventListener("abort", onAbort);
        result();
      };
      const check = () => { if (pc.iceGatheringState === "complete") finish(resolve); };
      const onCandidate = event => { if (!event.candidate) finish(resolve); };
      const onAbort = () => finish(() => reject(new Error("peer is closed")));
      const timer = setTimeout(() => finish(resolve), gatherTimeout);
      pc.addEventListener("icegatheringstatechange", check);
      pc.addEventListener("icecandidate", onCandidate);
      signal.addEventListener("abort", onAbort);
      check();
    });
  }

  async function localSignal(type, reservedChars) {
    await gathered();
    ensureAlive();
    const text = await encodeSignal(type, pc.localDescription.sdp, reservedChars);
    ensureAlive();
    connectTimer = setTimeout(() => fail("timeout"), connectTimeout);
    return text;
  }

  async function guarded(task) {
    try {
      return await task();
    } catch (error) {
      if (!closed()) teardown();
      throw error;
    }
  }

  return {
    /** Creates the pairing offer and resolves with its QR payload. */
    async offer(reservedChars = 0) {
      if (state !== "idle") throw new Error("peer is already in use");
      state = "offering";
      return guarded(async () => {
        start();
        wire(pc.createDataChannel(CHANNEL_LABEL, { ordered: true }));
        await pc.setLocalDescription(await pc.createOffer());
        ensureAlive();
        const text = await localSignal("offer", reservedChars);
        if (state === "offering") state = "offered";
        return text;
      });
    },

    /** Consumes an offer payload and resolves with the answer payload. */
    async answer(offerText) {
      if (state !== "idle") throw new Error("peer is already in use");
      state = "decoding";
      let sdp;
      try {
        sdp = await decodeSignal("offer", offerText);
      } catch (error) {
        if (state === "decoding") state = "idle";
        throw error;
      }
      ensureAlive();
      state = "answering";
      return guarded(async () => {
        start();
        pc.addEventListener("datachannel", event => {
          if (!closed() && !channel && event.channel.label === CHANNEL_LABEL) wire(event.channel);
        });
        await pc.setRemoteDescription({ type: "offer", sdp });
        ensureAlive();
        await pc.setLocalDescription(await pc.createAnswer());
        ensureAlive();
        const text = await localSignal("answer");
        if (state === "answering") state = "answered";
        return text;
      });
    },

    /** Consumes the answer payload on the device that created the offer. */
    async accept(answerText) {
      if (state !== "offered") throw new Error("no offer is waiting for an answer");
      state = "verifying";
      let sdp;
      try {
        sdp = await decodeSignal("answer", answerText);
      } catch (error) {
        if (state === "verifying") state = "offered";
        throw error;
      }
      ensureAlive();
      return guarded(async () => {
        await pc.setRemoteDescription({ type: "answer", sdp });
        ensureAlive();
        if (state === "verifying") state = "connecting";
      });
    },

    /** Sends a JSON-serializable object. Throws if the channel is not open. */
    send(message) {
      if (state !== "open" || channel?.readyState !== "open") throw new Error("channel is not open");
      const text = JSON.stringify(message);
      if (text.length > MAX_MESSAGE_CHARS) throw new Error("message is too large");
      channel.send(text);
    },

    /** Closes the connection and releases timers. Does not call `onClose`. */
    close() {
      if (!closed()) teardown();
    },
  };
}
