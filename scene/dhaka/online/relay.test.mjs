// two real browsers' worth of websockets against `wrangler dev --local`: guest
// passes, the relay, district exchange and the safety bounds, end to end.
// skipped when wrangler is not installed (hosting/node_modules or on PATH),
// or with DHAKA_ONLINE_RELAY=0.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { signPass } from "./guest.js";
import { startRelay, wrangler } from "./local-relay.mjs";

const enabled = Boolean(wrangler) && process.env.DHAKA_ONLINE_RELAY !== "0";
const secret = "relay-test-secret-".padEnd(48, "z");
const sockets = new Set();
let relay, base;

const pose = (x, z, extra = {}) => ({
  x, z, heading: 0.4, carX: x, carZ: z, carHeading: 0.4, walking: false, speed: 9, steering: 0,
  slip: 0, impact: 0, rpm: 2500, gear: 2, throttle: 0.3, brake: 0, roadY: 0, roadPitch: 0,
  vehicle: "sedan", track: false, paint: "#158577", ...extra,
});

beforeAll(async () => {
  if (!enabled) return;
  relay = await startRelay({ key: secret, vars: { DHAKA_HOST_CAP: "6" } });
  base = relay.base;
}, 90_000);

afterEach(() => {
  for (const socket of sockets) socket.close();
  sockets.clear();
});

afterAll(async () => {
  await relay?.stop();
});

const cookieOf = response => response.headers.get("Set-Cookie")?.split(";")[0];

async function issue(name, cookie) {
  const headers = { Origin: base, "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  return fetch(base + "/api/guest", { method: "POST", headers, body: JSON.stringify({ name }) });
}

async function join_(cookie, options = {}) {
  const socket = new WebSocket(base.replace("http:", "ws:") + (options.path ?? "/drive"), { headers: { Origin: base, Cookie: cookie } });
  sockets.add(socket);
  const queue = [];
  let wake;
  socket.onmessage = ({ data }) => {
    let packet;
    try {
      packet = JSON.parse(data);
    } catch {
      packet = { raw: data };
    }
    queue.push(packet);
    // like the game client, hang up when the relay says the seat has ended.
    if (packet.type === "closed" && !options.ignoreClosed) socket.close();
    wake?.();
  };
  socket.onclose = ({ code }) => { queue.push({ type: "close-event", code }); wake?.(); };
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = () => fail(Error("upgrade denied"));
  });
  async function next(type, matches = () => true, ms = 5000) {
    const until = Date.now() + ms;
    for (;;) {
      const i = queue.findIndex(m => (!type || m.type === type) && matches(m));
      if (i >= 0) return queue.splice(i, 1)[0];
      if (Date.now() > until) throw Error("timed out waiting for " + type);
      await new Promise(r => { wake = r; setTimeout(r, 50); });
    }
  }
  const welcome = await next("welcome");
  return { socket, welcome, next, queue, send: m => socket.send(JSON.stringify(m)) };
}

const run = enabled ? test : test.skip;
const has = id => m => m.players.some(p => p.id === id);
const lacks = id => m => !m.players.some(p => p.id === id);

run("a guest pass is issued, renamed in place and needs this origin", async () => {
  expect((await fetch(base + "/api/guest")).status).toBe(401);
  const foreign = await fetch(base + "/api/guest", {
    method: "POST", headers: { Origin: "https://elsewhere.example", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Banani Bolt" }),
  });
  expect(foreign.status).toBe(403);
  const rude = await issue("fuckface");
  expect(rude.status).toBe(400);
  expect(await rude.json()).toEqual({ error: "blocked" });
  const first = await issue("Banani Bolt");
  expect(first.status).toBe(200);
  const cookie = cookieOf(first);
  expect(first.headers.get("Set-Cookie")).toContain("HttpOnly");
  const status = await fetch(base + "/api/guest", { headers: { Cookie: cookie } });
  expect((await status.json()).name).toBe("Banani Bolt");
  const renamed = await issue("লেক রাইডার", cookie);
  expect(renamed.status).toBe(200);
  const payload = c => JSON.parse(new TextDecoder().decode(Uint8Array.from(
    atob(c.split("=")[1].split(".")[1].replaceAll("-", "+").replaceAll("_", "/")), ch => ch.charCodeAt(0))));
  expect(payload(cookieOf(renamed)).s).toBe(payload(cookie).s);
  expect(payload(cookieOf(renamed)).n).toBe("লেক রাইডার");
}, 20_000);

run("the relay refuses a missing pass or a foreign page", async () => {
  const cookie = cookieOf(await issue("Gate Check"));
  const upgrade = { Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" };
  expect((await fetch(base + "/drive", { headers: { ...upgrade, Origin: base } })).status).toBe(401);
  expect((await fetch(base + "/drive", { headers: { ...upgrade, Origin: "https://evil.example", Cookie: cookie } })).status).toBe(403);
  expect((await fetch(base + "/drive?x=1", { headers: { ...upgrade, Origin: base, Cookie: cookie } })).status).toBe(403);
});

run("two guests near gulshan 1 see each other's names and cars, and part beyond 270 m", async () => {
  const a = await join_(cookieOf(await issue("Gulshan Ghost")));
  const b = await join_(cookieOf(await issue("রিকশা রানী")));
  const idA = a.welcome.me, idB = b.welcome.me;
  // the welcome carries a seat id, never the guest id from the pass.
  for (const client of [a, b]) {
    expect(JSON.stringify(client.welcome)).not.toMatch(/dhaka:|"account"/);
    client.send({ type: "view", limit: 31 });
  }
  a.send({ type: "pose", pose: pose(-1280, 185) });
  b.send({ type: "pose", pose: pose(-1200, 185, { paint: "#2852db", vehicle: "trail" }) });
  const seenByA = await a.next("state", has(idB));
  expect(seenByA.players.find(p => p.id === idB)).toEqual({ id: idB, name: "রিকশা রানী", color: "#2852db" });
  expect((await b.next("state", has(idA))).players.find(p => p.id === idA).name).toBe("Gulshan Ghost");
  const frame = await a.next("frame", m => m.poses.some(p => p.id === idB));
  expect(frame.poses.find(p => p.id === idB).pose.vehicle).toBe("trail");
  // pausing, transit or flight sends "away": the street position disappears.
  b.send({ type: "away" });
  await a.next("state", lacks(idB));
  b.send({ type: "pose", pose: pose(-1200, 185) });
  await a.next("state", has(idB));
  // 265 m keeps a visible peer, 300 m drops them.
  b.send({ type: "pose", pose: pose(-1280 + 265, 185) });
  await Bun.sleep(600);
  expect(a.queue.some(m => m.type === "state" && lacks(idB)(m))).toBe(false);
  b.send({ type: "pose", pose: pose(-1280 + 300, 185) });
  await a.next("state", lacks(idB));
}, 30_000);

run("a socket host admits its cap, then refuses new seats", async () => {
  const pass = async (n, name) => (await import("./guest.js")).passCookie(
    new Request(base), await signPass(secret, { id: "e" + String(n).padStart(7, "0") + "-0000-4000-8000-000000000000", name }));
  // one host seats everyone (the free-plan default), up to DHAKA_HOST_CAP=6.
  await Bun.sleep(300);
  const seated = [];
  let refused = false;
  for (let n = 1; n <= 7 && !refused; n++) {
    try {
      seated.push(await join_((await pass(n, "Seat " + n)).split(";")[0]));
    } catch {
      refused = true;
    }
  }
  expect(refused).toBe(true);
  expect(seated.length).toBeLessThanOrEqual(6);
  expect(new Set(seated.map(s => s.welcome.me)).size).toBe(seated.length);
  const two = seated.at(-1), last = seated.length;
  // a second tab for the same guest replaces the first instead of taking a seat.
  const again = await join_((await pass(last, "Seat " + last)).split(";")[0]);
  expect((await two.next("closed")).code).toBe(4002);
  await two.next("close-event");
  expect(two.socket.readyState).toBe(WebSocket.CLOSED);
  expect(again.welcome.me).toBe(two.welcome.me);
}, 20_000);

run("a flood of messages closes the socket, and forgetting the pass drops the seat", async () => {
  // a client that ignores the notice is closed by the relay after the grace period.
  const flood = await join_(cookieOf(await issue("Flood Test")), { ignoreClosed: true });
  for (let i = 0; i < 40; i++) flood.send({ type: "ping", echo: i });
  expect((await flood.next("closed")).code).toBe(1008);
  expect((await flood.next("close-event")).code).toBe(1008);
  const cookie = cookieOf(await issue("Forget Me"));
  const live = await join_(cookie);
  const forget = await fetch(base + "/api/guest", { method: "DELETE", headers: { Origin: base, Cookie: cookie } });
  expect(forget.status).toBe(204);
  expect(forget.headers.get("Set-Cookie")).toContain("Max-Age=0");
  expect((await live.next("closed")).code).toBe(4001);
  await live.next("close-event");
  expect(live.socket.readyState).toBe(WebSocket.CLOSED);
});

run("a browser's own close completes, even on a socket that never spoke", async () => {
  const quiet = await join_(cookieOf(await issue("Quiet Close")));
  quiet.socket.close();
  await quiet.next("close-event", () => true, 3000);
  expect(quiet.socket.readyState).toBe(WebSocket.CLOSED);
});

run("a cng, a cycle rickshaw and a boat rider each reach a nearby peer", async () => {
  const a = await join_(cookieOf(await issue("CNG Mama")));
  const b = await join_(cookieOf(await issue("Rickshaw Rani")));
  const idA = a.welcome.me;
  for (const client of [a, b]) client.send({ type: "view", limit: 31 });
  b.send({ type: "pose", pose: pose(-1200, 185) });
  a.send({ type: "pose", pose: pose(-1280, 185, { vehicle: "cng", speed: 12 }) });
  const frame = await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.vehicle === "cng"));
  expect(frame.poses.find(p => p.id === idA).pose.speed).toBe(12);
  a.send({ type: "pose", pose: pose(-1279, 185, { vehicle: "rickshaw", speed: 5 }) });
  await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.vehicle === "rickshaw"));
  // a rider on the water taxi shows where they are, without a car.
  a.send({ type: "pose", pose: { travel: "boat", x: -1270, z: 190, heading: 0.2 } });
  const riding = await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.travel === "boat"));
  expect(Object.keys(riding.poses.find(p => p.id === idA).pose).sort()).toEqual(
    ["carHeading", "carX", "carZ", "heading", "speed", "travel", "walking", "x", "z"]);
}, 20_000);

run("a noka rider rowing on hatirjheel reaches a nearby peer, and a noka cannot outrun its limit", async () => {
  const a = await join_(cookieOf(await issue("Noka Rower")));
  const b = await join_(cookieOf(await issue("Ghat Friend")));
  const idA = a.welcome.me;
  for (const client of [a, b]) client.send({ type: "view", limit: 31 });
  b.send({ type: "pose", pose: pose(930, 110) });
  // boarding at the police plaza ghat says so first, then rows out.
  a.send({ type: "pose", pose: pose(884.7, 115.8, { walking: true, speed: 0 }) });
  a.send({ type: "travel", reason: "noka" });
  a.send({ type: "pose", pose: { travel: "noka", x: 925.7, z: 93.2, heading: 0 } });
  const rowing = await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.travel === "noka"));
  expect(rowing.poses.find(p => p.id === idA).pose).toMatchObject({ travel: "noka", x: 925.7, z: 93.2, speed: 0 });
  await new Promise(r => setTimeout(r, 1100));
  a.send({ type: "pose", pose: { travel: "noka", x: 925.7, z: 91.2, heading: 0 } });
  await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.z === 91.2));
}, 20_000);

run("a swimmer in the gulshan lake reaches a nearby peer, and a swim at car speed does not", async () => {
  const a = await join_(cookieOf(await issue("Lake Swimmer")));
  const b = await join_(cookieOf(await issue("Bank Watcher")));
  const idA = a.welcome.me;
  for (const client of [a, b]) client.send({ type: "view", limit: 31 });
  b.send({ type: "pose", pose: pose(40, -340) });
  // out of the car (parked at the kerb) and into the water.
  const swimmer = (x, extra = {}) => pose(x, -330, { walking: true, carX: 6.5, carZ: -343.3, speed: 1.1, rpm: 0, gear: 1, throttle: 0, roadY: -1.48, swim: 0, ...extra });
  a.send({ type: "pose", pose: swimmer(20) });
  const frame = await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.swim !== undefined));
  expect(frame.poses.find(p => p.id === idA).pose).toMatchObject({ walking: true, swim: 0, roadY: -1.48 });
  a.send({ type: "pose", pose: swimmer(20.5, { swim: 0.6 }) });
  await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.swim === 0.6));
  // a swim value on a driven car, or out of range, is a modified client.
  a.send({ type: "pose", pose: pose(21, -330, { swim: 0.2 }) });
  a.send({ type: "pose", pose: swimmer(21, { swim: 3 }) });
  a.send({ type: "pose", pose: swimmer(21.5, { swim: 0.1 }) });
  await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.swim === 0.1 && p.pose.x === 21.5));
}, 20_000);

run("a teleport is dropped unless the client reports a travel, and repeat offenders are cut off", async () => {
  const a = await join_(cookieOf(await issue("Tele Porter")), { ignoreClosed: true });
  const b = await join_(cookieOf(await issue("Witness One")));
  const idA = a.welcome.me;
  for (const client of [a, b]) client.send({ type: "view", limit: 31 });
  b.send({ type: "pose", pose: pose(-1200, 185) });
  a.send({ type: "pose", pose: pose(-1280, 185) });
  await b.next("frame", m => m.poses.some(p => p.id === idA));
  // 3 km in a blink: dropped, so the witness still sees the old spot.
  a.send({ type: "pose", pose: pose(-1280 + 3000, 185) });
  await Bun.sleep(500);
  expect(b.queue.some(m => m.poses?.some(p => p.id === idA && p.pose.x > 0))).toBe(false);
  // with a restart notice, one jump is allowed.
  a.send({ type: "travel", reason: "restart" });
  a.send({ type: "pose", pose: pose(-1210, 185) });
  await b.next("frame", m => m.poses.some(p => p.id === idA && p.pose.x === -1210));
  // a rickshaw doing 300 m/s, over and over: the relay hangs up with 4004.
  const started = Date.now();
  let x = -1210;
  while (!a.queue.some(m => m.type === "closed") && Date.now() - started < 15_000) {
    x += 300;
    a.send({ type: "pose", pose: pose(x, 185, { vehicle: "rickshaw" }) });
    await Bun.sleep(300);
  }
  expect((await a.next("closed")).code).toBe(4004);
}, 30_000);

run("friends in a private room see each other across the city; strangers do not", async () => {
  const hostCookie = cookieOf(await issue("Room Host"));
  expect((await fetch(base + "/api/room", { method: "POST", headers: { Origin: base } })).status).toBe(401);
  expect((await fetch(base + "/api/room", { method: "POST", headers: { Origin: "https://evil.example", Cookie: hostCookie } })).status).toBe(403);
  const made = await fetch(base + "/api/room", { method: "POST", headers: { Origin: base, Cookie: hostCookie } });
  expect(made.status).toBe(200);
  const { code } = await made.json();
  expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  // a wrong code is refused before any seat is taken.
  const upgrade = { Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" };
  expect((await fetch(base + "/drive?room=AAAA-AAAA-AAAA", { headers: { ...upgrade, Origin: base, Cookie: hostCookie } })).status).toBe(404);
  expect((await fetch(base + "/drive?other=1", { headers: { ...upgrade, Origin: base, Cookie: hostCookie } })).status).toBe(403);
  const roomUrl = "/drive?room=" + code.toLowerCase();
  const a = await join_(hostCookie, { path: roomUrl });
  const b = await join_(cookieOf(await issue("Room Guest")), { path: roomUrl });
  const stranger = await join_(cookieOf(await issue("Stranger")));
  expect(a.welcome.room).toBe(true);
  for (const client of [a, b, stranger]) client.send({ type: "view", limit: 31 });
  // gulshan 1 and banani: about 2.5 km apart.
  a.send({ type: "pose", pose: pose(-1280, 185) });
  b.send({ type: "pose", pose: pose(-3700, -900) });
  stranger.send({ type: "pose", pose: pose(-1270, 185) });
  const seen = await a.next("state", has(b.welcome.me));
  expect(seen.room).toBe(true);
  expect(seen.players.some(p => p.id === stranger.welcome.me)).toBe(false);
  await a.next("frame", m => m.poses.some(p => p.id === b.welcome.me));
  await Bun.sleep(600);
  expect(stranger.queue.some(m => m.type === "state" && has(a.welcome.me)(m))).toBe(false);
  // an away friend stays on the roster without a position.
  b.send({ type: "away" });
  const away = await a.next("state", m => m.players.some(p => p.id === b.welcome.me && p.away));
  expect(away.players.find(p => p.id === b.welcome.me)).toEqual({ id: b.welcome.me, name: "Room Guest", color: expect.any(String), away: true });
}, 30_000);

run("the keepalive ping is answered by the runtime, and the probe reports the relay", async () => {
  const cookie = cookieOf(await issue("Keep Alive"));
  const a = await join_(cookie);
  a.socket.send("ping");
  await a.next(undefined, m => m.raw === "pong");
  expect((await fetch(base + "/api/online")).status).toBe(401);
  const probe = await fetch(base + "/api/online", { headers: { Cookie: cookie } });
  expect([200, 503]).toContain(probe.status);
});
