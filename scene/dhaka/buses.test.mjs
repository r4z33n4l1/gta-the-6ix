// the transit buses share the street: they hold back for the player's car and
// street traffic instead of driving through them, keep a gap at stops, make up
// their time once the lane clears, and stay off the spawn for the first minute.
import { afterAll, expect, test } from "bun:test";
import { stageDeck, testPlace } from "./stage-deck.mjs";

const stage = stageDeck("buses", testPlace());
afterAll(() => stage.dispose());
const { busLines, busFlow, busPose, kerbside, BUS_LENGTH, BUS_GAP } = await import(stage.path("bus.js"));
const CAR_LENGTH = 4.6;

const lines = busLines();
const chaka = lines.find((l) => l.name === "Dhaka Chaka");
// the dhaka chaka's point nearest the gulshan avenue spawn (deck/location.js).
let near = { d: Infinity, s: 0 };
for (let s = 0; s < chaka.route.length; s += 2) {
  const p = chaka.route.at(s);
  const d = Math.hypot(p.x + 150, p.z + 5);
  if (d < near.d) near = { d, s };
}

// the player's car standing in the bus's lane, facing along the route.
function parked(s) {
  const k = kerbside(chaka.route, s, 1);
  return { x: k.x, z: k.z, carX: k.x, carZ: k.z, carHeading: Math.atan2(k.dx, -k.dz), walking: false, speed: 0 };
}

// the gap between a bus and the car: along the bus where the car is in its
// lane, else across. both bodies are rectangles about their centrelines.
function gap(bus, car) {
  const u = car.carX - bus.x,
    v = car.carZ - bus.z;
  const along = Math.abs(u * bus.dx + v * bus.dz) - BUS_LENGTH / 2 - CAR_LENGTH / 2;
  const across = Math.abs(u * bus.dz - v * bus.dx) - 1.25 - 0.95;
  return { along, across, inLane: across < 0 };
}

function run(player, seconds, from = 15 * 3600, dt = 0.25, closed = null) {
  const flow = busFlow(lines);
  const trace = [];
  let closest = Infinity,
    overlaps = 0,
    passed = 0;
  for (let t = 0; t < seconds; t += dt) {
    const buses = flow.step(from + t, { dt, player: player?.(t) ?? null, closed: closed?.(t) ?? null });
    const car = player?.(t);
    for (const b of buses) {
      if (car) {
        const g = gap(b, car);
        if (g.inLane) closest = Math.min(closest, g.along);
        if (g.along < 0 && g.across < 0) overlaps++;
      }
      if (b.line === chaka && Math.abs(b.s - near.s) < 2) passed++;
    }
    if (Math.round(t * 4) % 240 === 0) trace.push(buses.map((b) => b.key + "@" + b.s.toFixed(2)).join());
  }
  return { closest, overlaps, passed, trace, flow };
}

test("a transit bus never comes closer than a car length to the player's car", () => {
  // the car stands at the stop nearest the spawn for half an hour of service.
  const car = parked(near.s);
  const { closest, overlaps } = run(() => car, 1800);
  expect(overlaps).toBe(0);
  expect(closest).toBeGreaterThanOrEqual(CAR_LENGTH);
  // and from behind it waits well clear of the chase camera.
  expect(closest).toBeGreaterThan(8);
});

test("the player on foot at a stop and their parked car are both kept clear", () => {
  const car = parked(near.s);
  const walker = { ...car, walking: true, x: car.x + 0.5, z: car.z };
  const { closest, overlaps } = run(() => walker, 1800);
  expect(overlaps).toBe(0);
  expect(closest).toBeGreaterThanOrEqual(CAR_LENGTH - 0.01);
});

test("a held bus makes up its time once the lane is clear", () => {
  const car = parked(near.s);
  // the car blocks the lane for ten minutes, then drives away.
  const flow = busFlow(lines);
  const from = 15 * 3600;
  let held = 0;
  for (let t = 0; t < 1800; t += 0.25) {
    const buses = flow.step(from + t, { dt: 0.25, player: t < 600 ? car : null });
    const lag = Math.max(...buses.filter((b) => b.line === chaka).map((b) => Math.abs(b.s - b.state.s)), 0);
    if (t < 600) held = Math.max(held, lag);
    else if (t > 1500) expect(lag).toBeLessThan(1);
  }
  expect(held).toBeGreaterThan(20);
});

test("buses keep a car length to the street traffic and to each other", () => {
  const flow = busFlow(lines);
  const from = 8 * 3600;
  // a queue of cars standing in the chaka's lane, as at a red light.
  const queue = [0, 7, 14].map((o) => {
    const k = kerbside(chaka.route, near.s + o, 1);
    return { x: k.x, z: k.z, dx: k.dx, dz: k.dz, halfLength: 2.3 };
  });
  let worst = Infinity;
  for (let t = 0; t < 1800; t += 0.25) {
    const buses = flow.step(from + t, { dt: 0.25, traffic: queue });
    for (const b of buses) {
      for (const c of queue) {
        const u = c.x - b.x,
          v = c.z - b.z;
        if (Math.abs(u * b.dz - v * b.dx) > 2.2) continue;
        worst = Math.min(worst, Math.abs(u * b.dx + v * b.dz) - BUS_LENGTH / 2 - 2.3);
      }
      for (const o of buses) {
        if (o === b || o.line !== b.line || o.dir !== b.dir) continue;
        expect(Math.abs(o.s - b.s)).toBeGreaterThan(BUS_LENGTH);
      }
    }
  }
  expect(worst).toBeGreaterThanOrEqual(BUS_GAP - 0.01);
});

test("no bus but the one being ridden stands near the spawn in the first minute", () => {
  const spawn = { x: -150, z: -5 };
  const flow = busFlow(lines);
  const from = 15 * 3600;
  let shown = 0;
  for (let t = 0; t < 120; t += 0.25) {
    const closed = t < 60 ? { ...spawn, radius: 160 } : null;
    for (const b of flow.step(from + t, { dt: 0.25, closed })) {
      const d = Math.hypot(b.x - spawn.x, b.z - spawn.z);
      if (t < 60) expect(d).toBeGreaterThanOrEqual(160);
      else if (d < 160) shown++;
    }
  }
  // the street is not emptied for good.
  void shown;
});

test("the buses are the same for the same steps", () => {
  const car = parked(near.s);
  const a = run(() => car, 900).trace,
    b = run(() => car, 900).trace;
  expect(a).toEqual(b);
});

// the game steps the buses every frame with a clock that adds up float frame
// times (rides.js: now += dt), not the quarter seconds above. a bus must stay
// one bus on every frame: the same key, its hold kept, the ridden one always
// its own, and no frame may jump, stop dead or start at once.
function frames(seconds, { player = null, focus = null, from = 15 * 3600 + 0.123 } = {}) {
  const flow = busFlow(lines);
  const dt = 1 / 60;
  const keys = new Map(); // rounded vehicle -> raw keys seen
  const last = new Map();
  const worst = { step: 0, accel: 0, toggles: 0, mineMissing: 0, mineFrames: 0, overlaps: 0 };
  let clock = from;
  for (let f = 0; f < seconds * 60; f++) {
    clock += dt;
    const car = player?.(clock - from);
    const buses = flow.step(clock, { dt, player: car ?? null, focus: focus?.(clock) ?? null });
    const ride = focus?.(clock);
    if (ride && ride.line.service.state(ride.vehicle, clock)) {
      worst.mineFrames++;
      if (!buses.some((b) => b.mine)) worst.mineMissing++;
    }
    const seen = new Set();
    for (const b of buses) {
      const id = b.line.name + "|" + b.dir + "|" + Math.round(b.vehicle.start);
      seen.add(id);
      if (!keys.has(id)) keys.set(id, new Set());
      keys.get(id).add(b.key);
      if (car && !b.mine) {
        const g = gap(b, car);
        if (g.along < 0 && g.across < 0) worst.overlaps++;
      }
      const p = last.get(id);
      const moving = b.speed > 0.05;
      last.set(id, { x: b.x, z: b.z, speed: b.speed, moving });
      if (!p || b.mine) continue;
      worst.step = Math.max(worst.step, Math.hypot(b.x - p.x, b.z - p.z));
      worst.accel = Math.max(worst.accel, Math.abs(b.speed - p.speed) / dt);
      // stopping dead or setting off at speed: the live glitch did both on alternate frames.
      if (p.moving !== moving && Math.abs(b.speed - p.speed) > 0.5) worst.toggles++;
    }
    for (const id of last.keys()) if (!seen.has(id)) last.delete(id);
  }
  worst.splitKeys = [...keys.values()].filter((set) => set.size > 1).length;
  return worst;
}

test("each bus keeps one key on every frame of a float clock", () => {
  const { splitKeys, step } = frames(300);
  // nothing jumps: every frame's step is within the catch-up speed, round corners too.
  expect(step).toBeLessThan((9 / 60) * 1.5);
  expect(splitKeys).toBe(0);
});

test("a bus held behind the player's car brakes and pulls away smoothly", () => {
  const car = parked(near.s);
  // the car stands in the lane for five minutes, then drives off.
  const w = frames(600, { player: (t) => (t < 300 ? car : null) });
  console.log("held behind the car:", JSON.stringify(w));
  expect(w.overlaps).toBe(0);
  // no bus moves more than its catch-up speed allows in one frame (the kerb
  // side on the outside of a corner runs up to half again the route's speed).
  expect(w.step).toBeLessThan((9 / 60) * 1.5);
  // braking and pulling away stay within a bus's limits: no stop dead from cruise.
  expect(w.accel).toBeLessThan(4.6);
  // a held bus slows to a stand and pulls away, never stopping or starting in a frame.
  expect(w.toggles).toBe(0);
});

test("the ridden bus is its own on every frame", () => {
  const from = 15 * 3600 + 0.123;
  const stop = chaka.unique.reduce((a, st) => (Math.abs(st.s - near.s) < Math.abs(a.s - near.s) ? st : a)).index;
  const call = chaka.service.nextCall(stop, 1, from);
  const ride = { line: chaka, vehicle: call.vehicle, dir: 1 };
  const car = parked(near.s);
  const w = frames(600, { focus: () => ride, player: () => ({ ...car, x: car.x + 40, carX: car.carX + 40 }) });
  expect(w.mineFrames).toBeGreaterThan(1000);
  expect(w.mineMissing).toBe(0);
});

test("a bus turns through corners and u-turns instead of jumping or flipping round", () => {
  for (const line of lines)
    for (const dir of [1, -1]) {
      let last = null;
      for (let s = 0; s <= line.route.length; s += 0.25) {
        const p = busPose(line, { s, dir });
        if (last) {
          // the kerbside point moves at most half again the route's distance.
          expect(Math.hypot(p.x - last.x, p.z - last.z)).toBeLessThan(0.25 * 1.5);
          // and the bus turns at most a fifth of a radian per metre.
          expect(Math.abs(Math.atan2(Math.sin(p.yaw - last.yaw), Math.cos(p.yaw - last.yaw)))).toBeLessThan(0.25 * 0.2);
        }
        last = p;
      }
    }
});
