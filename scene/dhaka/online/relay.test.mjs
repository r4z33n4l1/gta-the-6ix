// two real browsers' worth of websockets against `wrangler dev --local`: guest
// passes, the relay, district exchange and the safety bounds, end to end.
// skipped when wrangler is not installed (hosting/node_modules or on PATH),
// or with DHAKA_ONLINE_RELAY=0.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { signPass } from "./guest.js";

const repo = resolve(import.meta.dir, "../../..");
const local = join(repo, "hosting/node_modules/.bin/wrangler");
const wrangler = existsSync(local) ? local : Bun.which("wrangler");
const enabled = Boolean(wrangler) && process.env.DHAKA_ONLINE_RELAY !== "0";
const secret = "relay-test-secret-".padEnd(48, "z");
const sockets = new Set();
let dir, worker, base;

const pose = (x, z, extra = {}) => ({
  x, z, heading: 0.4, carX: x, carZ: z, carHeading: 0.4, walking: false, speed: 9, steering: 0,
  slip: 0, impact: 0, rpm: 2500, gear: 2, throttle: 0.3, brake: 0, roadY: 0, roadPitch: 0,
  vehicle: "sedan", track: false, paint: "#158577", ...extra,
});

beforeAll(async () => {
  if (!enabled) return;
  dir = await mkdtemp(join(tmpdir(), "dhaka-relay-"));
  const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = String(reservation.port);
  base = "http://127.0.0.1:" + port;
  await reservation.stop(true);
  const online = JSON.stringify(join(import.meta.dir, "worker.js"));
  await Bun.write(join(dir, "fixture.mjs"), `
    import { handleOnline } from ${online};
    export { DhakaDriveRooms, DhakaDriveDistrict } from ${online};
    export default { fetch(request, env, ctx) {
      if (new URL(request.url).pathname === "/ready") return new Response("ready");
      return handleOnline(request, env, ctx);
    } };
  `);
  await Bun.write(join(dir, "wrangler.json"), JSON.stringify({
    name: "dhaka-relay-test", main: "fixture.mjs", compatibility_date: "2026-06-01",
    vars: { GUEST_TOKEN_KEY: secret, DHAKA_HOST_CAP: "2" },
    durable_objects: { bindings: [
      { name: "DHAKA_DRIVES", class_name: "DhakaDriveRooms" },
      { name: "DHAKA_DISTRICTS", class_name: "DhakaDriveDistrict" },
    ] },
    migrations: [{ tag: "dhaka-online-v1", new_sqlite_classes: ["DhakaDriveRooms", "DhakaDriveDistrict"] }],
  }));
  worker = Bun.spawn([
    wrangler, "dev", "--local", "--ip", "127.0.0.1", "--port", port, "--inspector-port", "0",
    "--show-interactive-dev-session=false", "--log-level", "error",
  ], {
    cwd: dir, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
    stdout: "ignore", stderr: "inherit",
  });
  for (let i = 0; i < 600 && worker.exitCode === null; i++) {
    const ready = await fetch(base + "/ready").catch(() => null);
    if (ready && await ready.text() === "ready") return;
    await Bun.sleep(100);
  }
  throw Error("local relay worker did not start");
}, 90_000);

afterEach(() => {
  for (const socket of sockets) socket.close();
  sockets.clear();
});

afterAll(async () => {
  if (worker) {
    worker.kill();
    await worker.exited;
  }
  if (dir) await rm(dir, { recursive: true, force: true });
});

const cookieOf = response => response.headers.get("Set-Cookie")?.split(";")[0];

async function issue(name, cookie) {
  const headers = { Origin: base, "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  return fetch(base + "/api/guest", { method: "POST", headers, body: JSON.stringify({ name }) });
}

async function join_(cookie, options = {}) {
  const socket = new WebSocket(base.replace("http:", "ws:") + "/drive", { headers: { Origin: base, Cookie: cookie } });
  sockets.add(socket);
  const queue = [];
  let wake;
  socket.onmessage = ({ data }) => {
    const packet = JSON.parse(data);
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
  const one = await join_((await pass(1, "Seat One")).split(";")[0]);
  const two = await join_((await pass(2, "Seat Two")).split(";")[0]);
  expect(one.welcome.me).not.toBe(two.welcome.me);
  await expect(join_((await pass(3, "Seat Three")).split(";")[0])).rejects.toThrow("upgrade denied");
  // a second tab for the same guest replaces the first instead of taking a seat.
  const again = await join_((await pass(2, "Seat Two")).split(";")[0]);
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
