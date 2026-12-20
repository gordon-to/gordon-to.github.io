import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { createLanPeer, encodeSignal, decodeSignal } from "../backgammon/lan.mjs";

const HOST = "a=candidate:1 1 udp 2122260223 192.168.1.20 54321 typ host generation 0";
const HOST6 = "a=candidate:2 1 udp 2122194687 fe80::1234:5678:9abc:def0 54322 typ host generation 0";
const SRFLX = "a=candidate:3 1 udp 1686052607 203.0.113.9 54323 typ srflx raddr 192.168.1.20 rport 54321";
const RELAY = "a=candidate:4 1 udp 41885439 198.51.100.7 54324 typ relay raddr 0.0.0.0 rport 0";

let serial = 0;
function sdp(role, lines = [HOST]) {
  const id = `${role}${++serial}`;
  return [
    "v=0",
    "o=- 4611731400430051336 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    `a=ice-ufrag:${id}`,
    "a=ice-pwd:f3a9c2d41b7e58690ac4de12",
    "a=fingerprint:sha-256 4A:7B:19:C0:0E:D1:93:5F:22:8A:6C:B4:E7:30:91:AD:5D:C2:77:18:0B:F4:66:39:A1:CE:52:8D:70:2B:E9:14",
    `a=setup:${role === "offerer" ? "actpass" : "active"}`,
    "a=mid:0",
    "a=sctp-port:5000",
    ...lines,
    "",
  ].join("\r\n");
}

const registry = new Map();
const ufrag = text => /a=ice-ufrag:(\S+)/.exec(text)[1];

class FakeChannel extends EventTarget {
  constructor(label, options = {}) {
    super();
    this.label = label;
    this.ordered = options.ordered;
    this.maxRetransmits = options.maxRetransmits;
    this.readyState = "connecting";
    this.sent = [];
    this.peer = null;
  }
  send(text) {
    assert.equal(this.readyState, "open");
    this.sent.push(text);
    queueMicrotask(() => this.peer?.deliver(text));
  }
  deliver(data) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
  open() {
    this.readyState = "open";
    this.dispatchEvent(new Event("open"));
  }
  close() {
    if (this.readyState === "closed") return;
    this.readyState = "closed";
    this.dispatchEvent(new Event("close"));
    const peer = this.peer;
    this.peer = null;
    peer?.close();
  }
}

class FakePeer extends EventTarget {
  static gatherLines = [HOST];
  static neverGather = false;
  static instances = [];
  constructor(config) {
    super();
    this.config = config;
    this.iceGatheringState = "new";
    this.connectionState = "new";
    this.closed = false;
    this.channel = null;
    this.localDescription = null;
    FakePeer.instances.push(this);
  }
  createDataChannel(label, options) {
    this.channel = new FakeChannel(label, options);
    return this.channel;
  }
  async createOffer() { return { type: "offer", sdp: sdp("offerer", FakePeer.gatherLines) }; }
  async createAnswer() { return { type: "answer", sdp: sdp("answerer", FakePeer.gatherLines) }; }
  async setLocalDescription(description) {
    this.localDescription = description;
    registry.set(ufrag(description.sdp), this);
    if (FakePeer.neverGather) return;
    queueMicrotask(() => {
      this.iceGatheringState = "complete";
      this.dispatchEvent(new Event("icegatheringstatechange"));
    });
  }
  async setRemoteDescription(description) {
    this.remote = description;
    if (description.type === "offer") {
      this.offerer = registry.get(ufrag(description.sdp));
      return;
    }
    const answerer = registry.get(ufrag(description.sdp));
    const local = this.channel;
    const remote = new FakeChannel(local.label, { ordered: local.ordered });
    local.peer = remote;
    remote.peer = local;
    answerer.dispatchEvent(Object.assign(new Event("datachannel"), { channel: remote }));
    setTimeout(() => {
      this.setState("connected");
      answerer.setState("connected");
      local.open();
      remote.open();
    }, 0);
  }
  setState(value) {
    this.connectionState = value;
    this.dispatchEvent(new Event("connectionstatechange"));
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.channel?.close();
  }
}

const reset = () => {
  FakePeer.gatherLines = [HOST];
  FakePeer.neverGather = false;
  FakePeer.instances = [];
};

function pair(extra = {}) {
  reset();
  const log = { a: [], b: [] };
  const handlers = name => ({
    onOpen: () => log[name].push("open"),
    onMessage: message => log[name].push(message),
    onClose: reason => log[name].push(`close:${reason}`),
    RTCPeerConnection: FakePeer,
    ...extra,
  });
  return { a: createLanPeer(handlers("a")), b: createLanPeer(handlers("b")), log };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 10));

test("a signal round-trips, is smaller than the raw description, and stays a single QR payload", async () => {
  const description = sdp("offerer", [HOST, HOST6]);
  const text = await encodeSignal("offer", description);
  assert.match(text, /^bg1o[rz][A-Za-z0-9_-]+$/);
  assert.ok(text.length < description.length);
  assert.ok(text.length <= 2900);
  const decoded = await decodeSignal("offer", `  ${text}\n`);
  assert.equal(decoded, description);
});

test("signals keep only host candidates in both directions", async () => {
  const text = await encodeSignal("answer", sdp("answerer", [HOST, SRFLX, RELAY]));
  const decoded = await decodeSignal("answer", text);
  assert.ok(decoded.includes(HOST));
  assert.ok(!decoded.includes("srflx"));
  assert.ok(!decoded.includes("relay"));

  const hostile = "bg1or" + Buffer.from(sdp("offerer", [SRFLX, HOST, RELAY])).toString("base64url");
  const cleaned = await decodeSignal("offer", hostile);
  assert.ok(cleaned.includes(HOST) && !cleaned.includes("srflx") && !cleaned.includes("relay"));

  await assert.rejects(encodeSignal("offer", sdp("offerer", [SRFLX, RELAY])), /no host candidates/);
  const onlyRemote = "bg1or" + Buffer.from(sdp("offerer", [SRFLX])).toString("base64url");
  await assert.rejects(decodeSignal("offer", onlyRemote), /no host candidates/);
});

test("an oversized description sheds trailing candidates, preferring IPv4, until it fits", async () => {
  const many = Array.from({ length: 200 }, (_, i) =>
    `a=candidate:${i} 1 udp ${2122000000 - i} fd00:${i.toString(16)}:${(i * 7919).toString(16)}::${(i * 104729).toString(16)} ${40000 + i} typ host generation 0`);
  const prefix = "https://example.org/board-games/backgammon/#join=";
  const text = await encodeSignal("offer", sdp("offerer", [...many, HOST]), prefix.length);
  assert.ok((prefix + text).length <= 2900);
  assert.ok((await decodeSignal("offer", text)).includes(HOST));
});

test("invalid codes are rejected quickly and without side effects", async () => {
  const good = await encodeSignal("offer", sdp("offerer"));
  const bomb = "bg1oz" + deflateRawSync(Buffer.alloc(5_000_000, "a")).toString("base64url");
  const notSdp = "bg1or" + Buffer.from("hello").toString("base64url");
  const cases = [
    "",
    "garbage",
    undefined,
    null,
    42,
    good.slice(0, 20),
    good.slice(0, -3),
    good.replace("bg1o", "bg1a"),
    good.replace("bg1o", "bg2o"),
    good.slice(0, 5) + "!!" + good.slice(5),
    "bg1ox" + good.slice(5),
    "bg1or" + "A".repeat(3000),
    "bg1oz" + "A".repeat(20),
    "bg1or" + "A".repeat(5000),
    "bg1or" + Buffer.from([0xff, 0xfe, 0xfd]).toString("base64url"),
    notSdp,
    bomb,
  ];
  for (const input of cases) await assert.rejects(decodeSignal("offer", input), Error, String(input).slice(0, 30));
  await assert.rejects(decodeSignal("answer", good), /expected a answer code/);
});

test("two peers pair, exchange JSON objects, and report a remote disconnect once", async () => {
  const { a, b, log } = pair();
  const offer = await a.offer();
  const answer = await b.answer(offer);
  await a.accept(answer);
  await settle();
  assert.deepEqual(log.a, ["open"]);
  assert.deepEqual(log.b, ["open"]);

  a.send({ type: "roll", dice: [3, 1] });
  b.send({ type: "ack", ok: true });
  await settle();
  assert.deepEqual(log.b[1], { type: "roll", dice: [3, 1] });
  assert.deepEqual(log.a[1], { type: "ack", ok: true });

  a.close();
  await settle();
  assert.deepEqual(log.a, ["open", { type: "ack", ok: true }]);
  assert.deepEqual(log.b.slice(2), ["close:remote closed"]);
  assert.throws(() => b.send({}), /not open/);
  b.close();
  assert.equal(log.b.filter(entry => typeof entry === "string" && entry.startsWith("close")).length, 1);
});

test("the peer uses no ICE servers and an ordered, fully reliable channel", async () => {
  const { a, b } = pair();
  const answer = await b.answer(await a.offer());
  await a.accept(answer);
  for (const instance of FakePeer.instances) {
    assert.deepEqual(instance.config.iceServers, []);
  }
  const channel = FakePeer.instances[0].channel;
  assert.equal(channel.ordered, true);
  assert.equal(channel.maxRetransmits, undefined);
  a.close();
  b.close();
});

test("malformed incoming messages are ignored", async () => {
  const { a, b, log } = pair();
  await a.accept(await b.answer(await a.offer()));
  await settle();
  const channel = FakePeer.instances[0].channel.peer;
  for (const data of ["{", "7", "null", `"text"`, "x".repeat(70000), new ArrayBuffer(4)]) channel.deliver(data);
  channel.deliver('{"ok":1}');
  assert.deepEqual(log.a, ["open"]);
  assert.deepEqual(log.b, ["open", { ok: 1 }]);
  a.close();
  b.close();
});

test("invalid input rejects without closing, so the user can scan again", async () => {
  const { a, b, log } = pair();
  await assert.rejects(b.answer("not a code"), /not a backgammon code/);
  const offer = await a.offer();
  await assert.rejects(a.accept("not a code"), /not a backgammon code/);
  await assert.rejects(a.accept(offer), /expected a answer code/);
  const answer = await b.answer(offer);
  await a.accept(answer);
  await settle();
  assert.deepEqual(log.a, ["open"]);
  assert.deepEqual(log.b, ["open"]);
  a.close();
  b.close();
});

test("calls in the wrong order or state reject", async () => {
  const { a, b } = pair();
  await assert.rejects(a.accept("bg1ar"), /no offer/);
  await a.offer();
  await assert.rejects(a.offer(), /already in use/);
  await assert.rejects(a.answer("x"), /already in use/);
  assert.throws(() => a.send({}), /not open/);
  a.close();
  b.close();
  await assert.rejects(a.offer(), /already in use/);
});

test("gathering stops at the timeout and still produces a signal when a host candidate exists", async () => {
  const { a } = pair({ gatherTimeout: 20 });
  FakePeer.neverGather = true;
  const started = Date.now();
  const offer = await a.offer();
  assert.ok(Date.now() - started < 1000);
  assert.ok((await decodeSignal("offer", offer)).includes(HOST));
  a.close();
});

test("gathering that yields no host candidate rejects and cleans up", async () => {
  const { a, log } = pair({ gatherTimeout: 20 });
  FakePeer.gatherLines = [];
  await assert.rejects(a.offer(), /no host candidates/);
  assert.equal(FakePeer.instances[0].closed, true);
  assert.deepEqual(log.a, []);
  await assert.rejects(a.offer(), /already in use/);
});

test("closing during gathering rejects the pending call", async () => {
  const { a } = pair({ gatherTimeout: 60000 });
  FakePeer.neverGather = true;
  const pending = a.offer();
  await settle();
  a.close();
  await assert.rejects(pending, /closed/);
  assert.equal(FakePeer.instances[0].closed, true);
});

test("a pairing that never completes times out through onClose", async () => {
  const { a, log } = pair({ connectTimeout: 30 });
  await a.offer();
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.deepEqual(log.a, ["close:timeout"]);
  assert.equal(FakePeer.instances[0].closed, true);
  assert.throws(() => a.send({}), /not open/);
});

test("a failed connection closes once with the failure reason", async () => {
  const { a, b, log } = pair();
  await a.accept(await b.answer(await a.offer()));
  await settle();
  FakePeer.instances[0].setState("failed");
  FakePeer.instances[0].setState("failed");
  await settle();
  assert.deepEqual(log.a, ["open", "close:failed"]);
  assert.deepEqual(log.b, ["open", "close:remote closed"]);
});

test("a disconnect that recovers within the grace period keeps the channel, otherwise closes", async () => {
  const { a, b, log } = pair({ disconnectGrace: 40 });
  await a.accept(await b.answer(await a.offer()));
  await settle();
  const pc = FakePeer.instances[0];
  pc.setState("disconnected");
  pc.setState("connected");
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.deepEqual(log.a, ["open"]);
  pc.setState("disconnected");
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.deepEqual(log.a, ["open", "close:disconnected"]);
  b.close();
});

test("a missing WebRTC implementation rejects instead of hanging", async () => {
  const peer = createLanPeer({ RTCPeerConnection: null });
  if (globalThis.RTCPeerConnection) return;
  await assert.rejects(peer.offer(), /not supported/);
});
