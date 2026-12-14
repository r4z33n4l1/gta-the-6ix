// headless guests for the load test. each bot takes a guest pass from
// /api/guest, opens /drive and drives a scripted loop with the real protocol
// and the game's own send policy (deck/dhaka-online-rate.js).
//
//   bun scene/dhaka/online/bots.mjs --base http://127.0.0.1:8787 --bots 50 --seconds 60
//
// local relays only: the script refuses any host but 127.0.0.1 or localhost,
// so it can never spend the public site's free quota or crowd real players.
import { keepalive, keepaliveMs, sendInterval, wirePose } from "../deck/dhaka-online-rate.js";

// places in the game's local metres (x south, z west of gulshan 1).
export const places = {
  gulshan1: [-1280, 185],
  gulshan2: [-2300, -300],
  banani: [-2000, 1000],
  baridhara: [-2600, -1300],
  mohakhali: [600, 1100],
  tejgaon: [2500, 2500],
  uttara: [-9000, 1500],
  dhanmondi: [6500, 5000],
  motijheel: [7500, -1500],
  mirpur: [-3500, 6500],
};
const paints = ["#dc283a", "#2852db", "#ff751e", "#158577", "#f6fbfc", "#ffca28", "#6899c7", "#343b48"];
const kinds = ["sedan", "sedan", "trail", "cng", "rickshaw"];
const speeds = { sedan: 16, trail: 14, cng: 11, rickshaw: 5 };

export function assertLocal(base) {
  const host = new URL(base).hostname;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) {
    throw Error("bots only run against a local relay, never " + host);
  }
}

// a deterministic plan per bot: where it drives, in what, and how fast.
export function plan(index, { packed = 0.5, seed = 1 } = {}) {
  let s = (seed * 7919 + index * 104729) % 2147483647 || 1;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const tight = random() < packed;
  const names = Object.keys(places);
  const [cx, cz] = tight ? places.gulshan1 : places[names[1 + Math.floor(random() * (names.length - 1))]];
  const vehicle = kinds[Math.floor(random() * kinds.length)];
  const parked = random() < 0.2;
  return {
    vehicle, parked, paint: paints[index % paints.length],
    cx: cx + (random() - 0.5) * (tight ? 160 : 600), cz: cz + (random() - 0.5) * (tight ? 160 : 600),
    radius: 40 + random() * (tight ? 80 : 200), phase: random() * Math.PI * 2,
    speed: parked ? 0 : speeds[vehicle] * (0.6 + random() * 0.6),
  };
}

// the local pose at time t (seconds) on the bot's loop.
export function poseAt(p, t) {
  const angle = p.phase + (p.speed / p.radius) * t;
  const x = p.cx + Math.cos(angle) * p.radius, z = p.cz + Math.sin(angle) * p.radius;
  const heading = angle + Math.PI / 2;
  return {
    x, z, heading, carX: x, carZ: z, carHeading: heading, walking: false, speed: p.speed,
    steering: p.speed ? 0.2 : 0, slip: 0, impact: 0, rpm: p.speed ? 2400 : 800, gear: p.speed ? 2 : 1,
    throttle: p.speed ? 0.3 : 0, brake: 0, roadY: 0, roadPitch: 0, vehicle: p.vehicle, paint: p.paint,
  };
}

// one bot. policy "adaptive" is the game client's; "fixed" sends every 70 ms
// like the client before this tuning. latency: shared map of send times.
export async function bot(base, index, { policy = "adaptive", packed, view = 31, sent, onPacket, seed } = {}) {
  assertLocal(base);
  const p = plan(index, { packed, seed });
  const issued = await fetch(base + "/api/guest", {
    method: "POST", headers: { Origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Bot " + String(index).padStart(3, "0") }),
  });
  if (!issued.ok) throw Error("pass refused: " + issued.status);
  const cookie = issued.headers.get("Set-Cookie").split(";")[0];
  const socket = new WebSocket(base.replace("http", "ws") + "/drive", { headers: { Origin: base, Cookie: cookie } });
  const stats = { up: 0, upBytes: 0, down: 0, downBytes: 0, poses: 0, peers: 0, nearest: Infinity, closed: null };
  let me, timer, alive = true, last = "", lastAt = -Infinity, lastOut = performance.now(), seq = 0;
  const peers = new Map();
  const started = performance.now();
  function send(text) {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(text);
    lastOut = performance.now();
    stats.up++;
    stats.upBytes += text.length;
  }
  socket.onmessage = ({ data }) => {
    const now = performance.now();
    stats.down++;
    stats.downBytes += data.length;
    if (data === "pong") return;
    const m = JSON.parse(data);
    if (m.type === "welcome") {
      me = m.me;
      send(JSON.stringify({ type: "view", limit: view }));
    }
    if (m.type === "state") {
      const ids = new Set(m.players.map(q => q.id));
      for (const id of peers.keys()) if (!ids.has(id)) peers.delete(id);
      stats.peers = m.players.length - 1;
    }
    if (m.type === "closed") stats.closed = m.code;
    for (const pose of m.poses ?? (m.type === "pose" ? [m] : [])) {
      stats.poses++;
      peers.set(pose.id, pose.pose);
      onPacket?.(pose, now);
    }
  };
  socket.onclose = ({ code }) => { stats.closed ??= code; alive = false; clearTimeout(timer); };
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = () => fail(Error("upgrade refused"));
  });
  function step() {
    if (!alive) return;
    const now = performance.now();
    const local = poseAt(p, (now - started) / 1000);
    let nearest = Infinity;
    for (const q of peers.values()) nearest = Math.min(nearest, Math.hypot(q.x - local.x, q.z - local.z));
    stats.nearest = nearest;
    const every = policy === "fixed" ? 70 : sendInterval({ peers: peers.size || stats.peers, nearest, speed: local.speed });
    if (me && now - lastAt >= every) {
      const pose = wirePose(local);
      // a bot carries a sequence number in rpm, so receivers can time fan-out.
      const key = JSON.stringify({ ...pose, rpm: 0 });
      if (key !== last || policy === "fixed") {
        seq = (seq + 1) % 1000;
        pose.rpm = seq * 10;
        sent?.set(me + ":" + seq * 10, now);
        send(JSON.stringify({ type: "pose", pose }));
        last = key;
        lastAt = now;
      }
    }
    // the relay ends a seat after 25 s without a message, and a parked car
    // sends nothing, so a quiet socket says it is alive (answered for free).
    if (now - lastOut > keepaliveMs) send(keepalive);
    timer = setTimeout(step, 20);
  }
  step();
  return {
    stats, plan: p,
    get me() { return me; },
    close() {
      alive = false;
      clearTimeout(timer);
      socket.close();
    },
  };
}

if (import.meta.main) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf("--" + name);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const base = arg("base", "http://127.0.0.1:8787");
  assertLocal(base);
  const count = Number(arg("bots", 20)), seconds = Number(arg("seconds", 30));
  const fleet = [];
  for (let i = 0; i < count; i++) fleet.push(await bot(base, i, { policy: arg("policy", "adaptive"), packed: Number(arg("packed", 0.5)) }));
  await Bun.sleep(seconds * 1000);
  const up = fleet.reduce((n, b) => n + b.stats.up, 0);
  console.log(JSON.stringify({ bots: count, seconds, upPerBotPerSecond: up / count / seconds }));
  for (const b of fleet) b.close();
}
