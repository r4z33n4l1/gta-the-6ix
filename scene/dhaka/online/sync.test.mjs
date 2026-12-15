// the client's side of the free-plan budget and of smooth remote cars: the
// adaptive send rate, the wire pose, jump notices, remote motion, arrival
// toasts and the room and fallback helpers.
import { expect, test } from "bun:test";
import { Arrivals, Motion } from "../deck/dhaka-online-motion.js";
import { jumped, keepalive, keepaliveMs, sendInterval, wirePose } from "../deck/dhaka-online-rate.js";
import { backoff, checkRoom, createRoom, linkedRoom, relayStatus, roomCode, roomLink, soloReasons } from "../deck/dhaka-guest.js";
import { cleanPose, quantize } from "./districts.js";
import { keepalive as relayKeepalive } from "./rooms-keepalive.js";

const local = (extra = {}) => ({
  x: -1280.123456, z: 185.98765, heading: 0.40001, carX: -1280.123456, carZ: 185.98765, carHeading: 0.40001,
  walking: false, speed: 12.3456, steering: 0.1, slip: 0, impact: 0, rpm: 2534.7, gear: 2, throttle: 0.31234,
  brake: 0, roadY: 0, roadPitch: 0, vehicle: "cng", paint: "#158577", credits: 900, ...extra,
});
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("send less when alone, far from others or stopped; most beside another car", () => {
  expect(sendInterval({ peers: 0 })).toBe(1500);
  expect(sendInterval({ peers: 2, nearest: 2000, speed: 20 })).toBe(1000);
  expect(sendInterval({ peers: 1, nearest: 20, speed: 0 })).toBe(400);
  expect(sendInterval({ peers: 1, nearest: 20, speed: 15 })).toBe(100);
  expect(sendInterval({ peers: 1, nearest: 80, speed: 15 })).toBe(150);
  expect(sendInterval({ peers: 1, nearest: 200, speed: 15 })).toBe(250);
  // never faster than the relay's 80 ms tick.
  for (const nearest of [0, 10, 50, 120, 260, 5000]) expect(sendInterval({ peers: 3, nearest, speed: 30 })).toBeGreaterThanOrEqual(100);
});

test("the wire pose drops private fields, rounds, and passes the relay's checks", () => {
  const pose = wirePose(local());
  expect(pose.credits).toBeUndefined();
  expect(pose.x).toBe(-1280.12);
  expect(pose.rpm).toBe(2530);
  expect(cleanPose(pose)).toBeTruthy();
  expect(JSON.stringify(quantize(cleanPose(pose)))).toBe(JSON.stringify(cleanPose(pose)));
  // a parked car's jitter makes no new message.
  expect(JSON.stringify(wirePose(local({ x: -1280.1211, rpm: 2531 })))).toBe(JSON.stringify(pose));
  expect(keepalive).toBe(relayKeepalive[0]);
  expect(keepaliveMs).toBeLessThan(25_000 / 2);
});

test("a swimmer's dive goes on the wire only while on foot, and passes the relay", () => {
  const swimmer = wirePose(local({ walking: true, carX: -1270, swim: 0.4567, roadY: -1.9 }));
  expect(swimmer.swim).toBe(0.46);
  expect(cleanPose(swimmer)).toMatchObject({ swim: 0.46, walking: true });
  expect(JSON.stringify(quantize(cleanPose(swimmer)))).toBe(JSON.stringify(cleanPose(swimmer)));
  expect(wirePose(local({ swim: 0.4 })).swim).toBeUndefined();
  expect(wirePose(local({ walking: true, carX: -1270 })).swim).toBeUndefined();
});

test("a jump between frames that no vehicle could drive asks for a travel notice", () => {
  const a = { x: 0, z: 0, carX: 0, carZ: 0 };
  expect(jumped(null, a, 0.016)).toBe(false);
  expect(jumped(a, { x: 1.5, z: 0, carX: 1.5, carZ: 0 }, 0.016)).toBe(false);
  expect(jumped(a, { x: 3000, z: 0, carX: 3000, carZ: 0 }, 0.016)).toBe(true);
  // stepping out of a parked car keeps the car where it was.
  expect(jumped(a, { x: 2, z: 1, carX: 0, carZ: 0 }, 0.016)).toBe(false);
  // after a long stall the allowance grows with time.
  expect(jumped(a, { x: 300, z: 0, carX: 300, carZ: 0 }, 4)).toBe(false);
});

test("remote motion interpolates, survives a lost update and snaps on a teleport or a new vehicle", () => {
  const m = new Motion();
  const at = (x, t, extra = {}) => ({ timestamp: t, pose: { x, z: 0, carX: x, carZ: 0, heading: 0, carHeading: 0, speed: 10, walking: false, vehicle: "sedan", ...extra } });
  m.push(at(0, 1000), 1000);
  m.push(at(1, 1100), 1100);
  m.push(at(2, 1200), 1200);
  const mid = m.sample(1300).x;
  expect(mid).toBeGreaterThan(0.5);
  expect(mid).toBeLessThan(2.2);
  // a lost update: the next one 300 ms later still extends the same track.
  m.push(at(5, 1500), 1500);
  expect(m.frames.length).toBeGreaterThan(1);
  // 2 km away: a teleport starts a fresh track.
  m.push(at(2000, 1600), 1600);
  expect(m.frames.length).toBe(1);
  expect(m.sample(1700).x).toBe(2000);
  // the same place in a cng: also a fresh track, never a morph.
  m.push(at(2000.5, 1700, { vehicle: "cng" }), 1700);
  expect(m.frames.length).toBe(1);
  m.push({ timestamp: 1800, pose: { travel: "boat", x: 2001, z: 0, carX: 2001, carZ: 0, heading: 0, carHeading: 0, speed: 0, walking: false } }, 1800);
  expect(m.frames.length).toBe(1);
  expect(m.latest.travel).toBe("boat");
  // a slow update (alone, 1.5 s apart) does not throw the track away.
  const slow = new Motion();
  slow.push(at(0, 0), 0);
  slow.push(at(20, 1500), 1500);
  expect(slow.frames.length).toBe(2);
});

test("join and leave toasts skip the first roster and each repeat at most every 20 s", () => {
  const a = new Arrivals();
  const p = (id, name = id) => ({ id, name });
  expect(a.update([p("x"), p("y")], 0)).toEqual([]);
  expect(a.update([p("x"), p("y"), p("z")], 1000)).toEqual([{ kind: "join", player: p("z") }]);
  expect(a.update([p("x"), p("y")], 2000)).toEqual([{ kind: "leave", player: p("z") }]);
  // flapping at the edge: the second join and leave inside 20 s are quiet.
  expect(a.update([p("x"), p("y"), p("z")], 3000)).toEqual([]);
  expect(a.update([p("x"), p("y")], 4000)).toEqual([]);
  expect(a.update([p("x"), p("y"), p("z")], 30_000)).toEqual([{ kind: "join", player: p("z") }]);
  a.reset();
  expect(a.update([p("q")], 31_000)).toEqual([]);
});

test("room codes read loosely, links carry them, and bad answers fall back", async () => {
  expect(roomCode("abcd efgh jkmn")).toBe("ABCD-EFGH-JKMN");
  expect(roomCode("0o1l-iIII-2222")).toBe("0011-1111-2222");
  expect(roomCode("ABCD-EFGH-JKMU")).toBeNull();
  globalThis.location = new URL("https://dhaka.example/play/?x=1#y");
  expect(roomLink("ABCD-EFGH-JKMN")).toBe("https://dhaka.example/play/?room=ABCD-EFGH-JKMN");
  globalThis.location = new URL("https://dhaka.example/play/?room=abcdefghjkmn");
  expect(linkedRoom()).toBe("ABCD-EFGH-JKMN");
  expect(await createRoom(async () => json(200, { code: "ABCD-EFGH-JKMN", expires: 1 }))).toEqual({ code: "ABCD-EFGH-JKMN", expires: 1 });
  expect(await createRoom(async () => json(429, { error: "rate" }))).toEqual({ error: "rate" });
  expect(await createRoom(async () => { throw Error("down"); })).toEqual({ error: "unavailable" });
  expect(await checkRoom("ABCD-EFGH-JKMN", async () => json(404, {}))).toBe("expired");
  expect(await checkRoom("ABCD-EFGH-JKMN", async () => json(200, {}))).toBe("ok");
});

test("a failed connection learns whether the relay is full, out of quota or unreachable", async () => {
  globalThis.location = new URL("https://dhaka.example/play/");
  expect(await relayStatus(async () => json(200, { ok: true }))).toBe("ok");
  expect(await relayStatus(async () => json(503, { error: "quota" }))).toBe("quota");
  expect(await relayStatus(async () => json(503, { error: "full" }))).toBe("full");
  expect(await relayStatus(async () => json(503, { error: "offline" }))).toBe("offline");
  expect(await relayStatus(async () => { throw Error("dns"); })).toBe("offline");
  for (const reason of ["quota", "full", "offline", "expired", "implausible"]) {
    expect(soloReasons[reason][0]).toMatch(/\.$/);
    expect(soloReasons[reason][1]).toMatch(/[ঀ-৿]/);
  }
});

test("reconnects back off with jitter up to 30 s", () => {
  expect(backoff(0, () => 0)).toBe(1000);
  expect(backoff(3, () => 0)).toBe(8000);
  expect(backoff(10, () => 0)).toBe(30_000);
  expect(backoff(10, () => 1)).toBe(20_000);
});
