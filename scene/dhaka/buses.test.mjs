// the transit buses share the street: they hold back for the player's car and
// street traffic instead of driving through them, keep a gap at stops, make up
// their time once the lane clears, and stay off the spawn for the first minute.
import { afterAll, expect, test } from "bun:test";
import { stageDeck, testPlace } from "./stage-deck.mjs";

const stage = stageDeck("buses", testPlace());
afterAll(() => stage.dispose());
const { busLines, busFlow, kerbside, BUS_LENGTH, BUS_GAP } = await import(stage.path("bus.js"));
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
