import { expect, test } from "bun:test";
import { atlas, cleanPose, core, coverage, driveKey, home, hostCap, shards, viewLimits } from "./districts.js";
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
  expect(cleanPose(pose(0, 0, { walking: true, carX: 1000 }))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { speed: Infinity }))).toBeUndefined();
  expect(cleanPose(pose(0, 0, { roadY: 45 }))).toEqual(pose(0, 0, { roadY: 45 }));
  expect(cleanPose(null)).toBeUndefined();
});
