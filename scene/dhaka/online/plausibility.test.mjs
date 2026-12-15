import { expect, test } from "bun:test";
import {
  checkMove, freshGuard, judge, kindOf, maxSpeed, noteAway, noteTravel, slackMeters, strike, strikeLimit, travelsPerMinute,
} from "./plausibility.js";

const pose = (x, z = 0, extra = {}) => ({ x, z, carX: x, carZ: z, walking: false, speed: 10, vehicle: "sedan", ...extra });

test("each vehicle kind has its own top speed, and travel kinds their own", () => {
  expect(kindOf(pose(0))).toBe("sedan");
  expect(kindOf(pose(0, 0, { vehicle: "cng" }))).toBe("cng");
  expect(kindOf(pose(0, 0, { vehicle: "rickshaw" }))).toBe("rickshaw");
  expect(kindOf(pose(0, 0, { walking: true, carX: 10 }))).toBe("foot");
  expect(kindOf({ travel: "boat", x: 0, z: 0 })).toBe("boat");
  expect(kindOf({ travel: "noka", x: 0, z: 0 })).toBe("noka");
  expect(maxSpeed.noka).toBeGreaterThan(8 * 2.2);
  expect(maxSpeed.noka).toBeLessThan(maxSpeed.boat);
  expect(maxSpeed.rickshaw).toBeLessThan(maxSpeed.cng);
  expect(maxSpeed.cng).toBeLessThan(maxSpeed.trail);
  expect(maxSpeed.sedan).toBeLessThanOrEqual(100);
});

test("normal driving passes; a rickshaw cannot move like a sedan", () => {
  const g = freshGuard();
  expect(checkMove(g, pose(0), 0).ok).toBe(true);
  // 60 m in a second is fine for a sedan.
  expect(checkMove(g, pose(60), 1000).ok).toBe(true);
  const r = freshGuard();
  const rick = x => pose(x, 0, { vehicle: "rickshaw", speed: 5 });
  expect(checkMove(r, rick(0), 0).ok).toBe(true);
  expect(checkMove(r, rick(20), 1000).ok).toBe(true);
  // 14 m/s * 1.25 + 25 m slack = 42.5 m in one second at most.
  expect(checkMove(r, rick(20 + 60), 2000)).toEqual({ ok: false, reason: "teleport" });
  // the rejected pose did not move the reference.
  expect(checkMove(r, rick(40), 3000).ok).toBe(true);
});

test("a reported speed beyond the kind's limit is clamped, not trusted", () => {
  const g = freshGuard();
  const moved = checkMove(g, pose(0, 0, { vehicle: "cng", speed: 80 }), 0);
  expect(moved.ok).toBe(true);
  expect(moved.pose.speed).toBe(maxSpeed.cng);
  expect(checkMove(g, pose(0, 0, { vehicle: "cng", speed: -80 }), 10).pose.speed).toBe(-maxSpeed.cng);
});

test("a teleport needs a sanctioned travel notice, and each notice excuses one jump", () => {
  const g = freshGuard();
  checkMove(g, pose(0), 0);
  expect(checkMove(g, pose(5000), 100).ok).toBe(false);
  expect(noteTravel(g, "warp", 200)).toBe(false);
  expect(noteTravel(g, "restart", 200)).toBe(true);
  expect(checkMove(g, pose(5000), 300)).toMatchObject({ ok: true, reason: "travel" });
  expect(checkMove(g, pose(-5000), 400).ok).toBe(false);
  // an away (pause, ride, flight) excuses the return too.
  noteAway(g, 500);
  expect(checkMove(g, pose(-5000), 600).ok).toBe(true);
});

test("notices are rationed, and a notice expires", () => {
  const g = freshGuard();
  for (let i = 0; i < travelsPerMinute; i++) expect(noteTravel(g, "fly", i)).toBe(true);
  expect(noteTravel(g, "fly", 100)).toBe(false);
  expect(noteTravel(g, "fly", 60_100)).toBe(true);
  const h = freshGuard();
  checkMove(h, pose(0), 0);
  noteTravel(h, "metro", 0);
  expect(checkMove(h, pose(9000), 30_000).ok).toBe(false);
});

test("a parked car cannot slide away while its driver walks", () => {
  const g = freshGuard();
  checkMove(g, pose(0, 0, { walking: true, carX: 0, carZ: 0, x: 5 }), 0);
  expect(checkMove(g, { ...pose(6, 0, { walking: true }), carX: 300, carZ: 0 }, 500).ok).toBe(false);
  expect(checkMove(g, { ...pose(6, 0, { walking: true }), carX: 0, carZ: 0 }, 500).ok).toBe(true);
});

test("the reference survives a stall: a burst after a pause catches up", () => {
  const g = freshGuard();
  checkMove(g, pose(0), 0);
  // three seconds of queued motion at 40 m/s arrives at once.
  expect(checkMove(g, pose(120), 3000).ok).toBe(true);
  expect(checkMove(g, pose(120 + slackMeters - 1), 3000).ok).toBe(true);
});

test("strikes count once a second and end the seat at the limit", () => {
  const g = freshGuard();
  let ended = false;
  for (let t = 0; t < 2000; t += 50) ended ||= strike(g, t);
  expect(ended).toBe(false);
  expect(g.strikes.length).toBe(2);
  let t = 2000;
  while (!strike(g, t)) t += 1000;
  expect(g.strikes.length).toBe(strikeLimit);
  // strikes decay after a minute.
  const h = freshGuard();
  for (let i = 0; i < strikeLimit - 1; i++) strike(h, i * 1000);
  expect(strike(h, 120_000)).toBe(false);
});

test("the guard's reference stays small enough for a socket attachment", () => {
  const g = freshGuard();
  checkMove(g, { ...pose(1, 2), heading: 1, rpm: 3000, paint: "#158577", extra: "x".repeat(500) }, 0);
  expect(JSON.stringify(g).length).toBeLessThan(400);
  // the worst case: a full trail and anchors after a ride, every notice and
  // strike in use, beside a driver's full quantized pose. a durable object
  // socket attachment holds at most 2,048 bytes.
  const full = freshGuard();
  const at = (x, z) => ({ x: -12345.67 + x, z: 10234.56 + z, carX: -12001.23, carZ: 10000.01, walking: true, speed: 1.4, vehicle: "rickshaw" });
  for (let i = 0; i < 6; i++) checkMove(full, at(i, i), i * 900);
  checkMove(full, { travel: "rickshaw", x: -12339.67, z: 10240.56, heading: 0, carX: -12339.67, carZ: 10240.56, speed: 0 }, 6000);
  for (let i = 0; i < travelsPerMinute; i++) noteTravel(full, "restart", 1_700_000_000_000 + i);
  for (let i = 0; i < strikeLimit - 1; i++) strike(full, 1_700_000_000_000 + i * 1000);
  const driver = {
    account: "0123abcd-0000-4000-8000-000000000000", name: "Gulshan Ghost Rider 99", id: "a1b2c3d4", color: "#158577",
    room: "dhaka:room:ABCD-EFGH-JKMN",
    pose: { x: -12345.67, z: 10234.56, heading: 1.234, carX: -12001.23, carZ: 10000.01, carHeading: 1.234, walking: true,
      speed: 1.4, steering: 0.123, slip: 0.12, impact: 0.12, rpm: 2410, gear: 3, throttle: 0.45, brake: 0.1, roadY: 12.34,
      roadPitch: 0.123, vehicle: "rickshaw", track: false, paint: "#158577" },
    timestamp: 1_700_000_000_000, idle: 1_700_000_000_000, refresh: 1_700_000_000_000, credits: 23.5,
    updated: 1_700_000_000_000, limit: 31, frames: true, guard: full,
  };
  expect(JSON.stringify(driver).length).toBeLessThan(1800);
});

test("a noka rider is checked at a noka's pace once aboard", () => {
  const g = freshGuard();
  expect(checkMove(g, pose(900, 110, { walking: true, speed: 0 }), 0).ok).toBe(true);
  // boarding at the ghat: the berth is a few metres from the landing.
  expect(checkMove(g, { travel: "noka", x: 925, z: 93, heading: 0 }, 1000).ok).toBe(true);
  // rowing, or a majhi's ride fast-forwarded: 15 m in a second.
  expect(checkMove(g, { travel: "noka", x: 925, z: 78, heading: 0 }, 2000).ok).toBe(true);
  // 120 m in a second is no noka.
  expect(checkMove(g, { travel: "noka", x: 925, z: -42, heading: 0 }, 3000)).toEqual({ ok: false, reason: "teleport" });
  expect(noteTravel(freshGuard(), "noka", 0)).toBe(true);
});

// a swimmer as the client sends one (dhaka-online-rate.js wirePose).
const wire = (x, extra = {}) => ({
  x, z: -330, heading: 0.4, carX: 6.5, carZ: -343.3, carHeading: 0.87, walking: true, speed: 1.1, steering: 0,
  slip: 0, impact: 0, rpm: 0, gear: 1, throttle: 0, brake: 0, roadY: -1.48, roadPitch: 0,
  vehicle: "sedan", track: false, paint: "#158577", swim: 0, ...extra,
});

test("the relay accepts swimmers at swimming pace and refuses one moving like a car", () => {
  expect(kindOf(wire(0))).toBe("swim");
  expect(maxSpeed.swim).toBeLessThan(maxSpeed.foot);
  const g = freshGuard();
  expect(judge(g, { type: "pose", pose: wire(20) }, 0).pose.swim).toBe(0);
  // 1.2 m/s for ten seconds, diving half way down.
  expect(judge(g, { type: "pose", pose: wire(32, { swim: 0.5 }) }, 10_000).pose).toMatchObject({ swim: 0.5, x: 32 });
  // 150 m more in one second is no swimmer's stroke (a walker's 14 m/s
  // from the older references would still not reach it).
  expect(judge(g, { type: "pose", pose: wire(182) }, 11_000)).toEqual({ reject: true });
  // the reference did not move: a swimmer carrying on is fine.
  expect(judge(g, { type: "pose", pose: wire(33) }, 12_000).pose.x).toBe(33);
});

test("a swim field is only accepted on foot and within a dive", () => {
  const g = freshGuard();
  for (const bad of [
    wire(0, { walking: false, carX: 0, carZ: -330 }),
    wire(0, { swim: -0.1 }),
    wire(0, { swim: 1.5 }),
    wire(0, { swim: "deep" }),
  ])
    expect(judge(g, { type: "pose", pose: bad }, 0)).toEqual({ reject: true });
  const walker = wire(0);
  delete walker.swim;
  expect(judge(g, { type: "pose", pose: walker }, 0).pose.swim).toBeUndefined();
  expect(kindOf(walker)).toBe("foot");
});
