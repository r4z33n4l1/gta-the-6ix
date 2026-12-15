import { expect, test } from "bun:test";
import { atlas, cleanPose, core, coverage, driveKey, home, hostCap, models, quantize, shardCount, shards, travels, viewLimits } from "./districts.js";
import { exitRadius } from "./neighborhood.js";

const pose = (x, z, extra = {}) => ({
  x, z, heading: 0.4, carX: x, carZ: z, carHeading: 0.4, walking: false, speed: 12, steering: 0.1,
  slip: 0, impact: 0, rpm: 3000, gear: 2, throttle: 0.5, brake: 0, roadY: 0, roadPitch: 0,
  vehicle: "sedan", track: false, paint: "#158577", ...extra,
});

test("guest ids spread over sixteen socket hosts with a fixed cap", () => {
  const keys = new Set();
  for (let i = 0; i < 2000; i++) keys.add(driveKey(crypto.randomUUID()));
  expect(keys.size).toBe(shards);
  for (const key of keys) expect(key).toMatch(/^dhaka:drivers:[0-9a-f]$/);
  expect(driveKey("A1234567-0000-4000-8000-000000000000")).toBe("dhaka:drivers:a");
  expect(hostCap).toBe(56);
  expect(viewLimits).toEqual({ desktop: 31, mobile: 12 });
});

test("gulshan and banani get small core districts, the atlas larger ones", () => {
  expect(home(pose(0, 0))).toMatch(/^dhaka:core:/);
  expect(home(pose(-1280, 185))).toMatch(/^dhaka:core:/);
  expect(home(pose(-9000, 5000))).toMatch(/^dhaka:region:/);
  expect(home(pose(core.x1 + 10, 0))).toMatch(/^dhaka:region:/);
  // a driver deep in a core cell touches only that cell.
  expect([...coverage(pose(core.x0 + 550, core.z0 + 550))]).toEqual([home(pose(core.x0 + 550, core.z0 + 550))]);
});

test("anyone within the exit radius shares the viewer's home district", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) {
    // concentrate samples around the core edge where the tiers meet.
    const near = i % 2 === 0;
    const x = near ? core.x0 - 600 + random() * (core.x1 - core.x0 + 1200) : atlas.x0 + random() * (atlas.x1 - atlas.x0);
    const z = near ? core.z0 - 600 + random() * (core.z1 - core.z0 + 1200) : atlas.z0 + random() * (atlas.z1 - atlas.z0);
    const angle = random() * Math.PI * 2, r = random() * exitRadius;
    const viewer = pose(x, z);
    const peer = pose(x + Math.cos(angle) * r, z + Math.sin(angle) * r);
    expect(coverage(peer).has(home(viewer))).toBe(true);
  }
});

test("a walker is also published where their car is parked", () => {
  const walker = pose(-500, 0, { walking: true, carX: 500, carZ: 0 });
  expect(coverage(walker).has(home(pose(500, 0)))).toBe(true);
  expect(coverage(walker).has(home(pose(-500, 0)))).toBe(true);
});

test("poses outside the atlas, odd cars and private fields are dropped", () => {
  expect(cleanPose(pose(0, 0))).toEqual(pose(0, 0));
  expect(cleanPose({ ...pose(0, 0), name: "x", credits: 9 })).toEqual(pose(0, 0));
  expect(cleanPose(pose(atlas.x1 + 1, 0))).toBeUndefined();
  expect(cleanPose(pose(0, atlas.z0 - 1))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { vehicle: "gt" }))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { track: true }))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { paint: "#123456" }))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { carX: 5 }))).toBeUndefined();
  // a walker may be far from the parked car, after a hired ride for example.
  // the motion check keeps that car from sliding (plausibility.js).
  expect(cleanPose(pose(0, 0, { walking: true, carX: 3000 }))?.carX).toBe(3000);
  expect(cleanPose(pose(0, 0, { walking: true, carX: atlas.x1 + 5 }))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { speed: Infinity }))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { roadY: 45 }))).toEqual(pose(0, 0, { roadY: 45 }));
  expect(cleanPose(null)).toBeUndefined();
});

test("one socket host by default on the free plan, sixteen only when asked", () => {
  expect(shardCount({})).toBe(1);
  expect(shardCount({ DHAKA_SHARDS: "16" })).toBe(16);
  expect(shardCount({ DHAKA_SHARDS: "7" })).toBe(1);
  expect(driveKey("a1234567-0000-4000-8000-000000000000", 1)).toBe("dhaka:drivers");
});

test("every player vehicle syncs: both cars, the cng and the cycle rickshaw", () => {
  expect([...models]).toEqual(["sedan", "trail", "cng", "rickshaw"]);
  for (const vehicle of models) expect(cleanPose(pose(0, 0, { vehicle }))?.vehicle).toBe(vehicle);
  for (const vehicle of ["gt", "track", "plane", "", 7, "boat"]) expect(cleanPose(pose(0, 0, { vehicle }))).toBeUndefined();
  // every garage finish is accepted on every kind.
  expect(cleanPose(pose(0, 0, { vehicle: "rickshaw", paint: "#dc283a" }))?.paint).toBe("#dc283a");
});

test("a rider on a boat, the mrt or a bus shares only where they are", () => {
  expect([...travels]).toEqual(["boat", "metro", "bus", "cng", "rickshaw", "noka"]);
  expect(cleanPose({ travel: "noka", x: 925.7, z: 93.2, heading: 0, vehicle: "noka" })).toEqual(
    { travel: "noka", x: 925.7, z: 93.2, heading: 0, carX: 925.7, carZ: 93.2, carHeading: 0, walking: false, speed: 0 });
  const riding = cleanPose({ travel: "boat", x: 100, z: -40, heading: 1, name: "x", speed: 99, vehicle: "gt" });
  expect(riding).toEqual({ travel: "boat", x: 100, z: -40, heading: 1, carX: 100, carZ: -40, carHeading: 1, walking: false, speed: 0 });
  expect(cleanPose({ travel: "metro", x: 0, z: 0 })?.travel).toBe("metro");
  expect(cleanPose({ travel: "rocket", x: 0, z: 0 })).toBeUndefined();
  expect(cleanPose({ travel: "bus", x: atlas.x1 + 5, z: 0 })).toBeUndefined();
  expect(cleanPose({ travel: "bus", x: NaN, z: 0 })).toBeUndefined();
  expect(coverage(riding).has(home(riding))).toBe(true);
});

test("poses are rounded, so a parked car repeats the same bytes", () => {
  const a = quantize(cleanPose(pose(1.23456, 2.0001, { rpm: 812.4, throttle: 0.1 + 0.2, heading: 0.40004 })));
  const b = quantize(cleanPose(pose(1.23461, 2.0003, { rpm: 809.9, throttle: 0.3, heading: 0.40001 })));
  expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  expect(a.x).toBe(1.23);
  expect(a.rpm).toBe(810);
  expect(JSON.stringify(a).length).toBeLessThan(330);
});
