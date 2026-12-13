import { expect, test } from "bun:test";
import { districtArrivals } from "../../deck/road-arrival.js";
import { pinArrival, driveArrival } from "../editions/world/arrival.js";

// The same eastbound avenue in the detailed street graph and regional atlas.
const points = [[0, 150], [0, -150]];
const name = "Road 11";
const district = (one) => ({
  bounds: [-200, -200, 200, 200],
  roads: [{ name, points, width: 8, one }],
});
const atlas = (one) => ({ leftHandTraffic: true, roads: [[name, 8, 0, one, points.flat()]] });
const index = {
  nearest: () => ({ r: 0, k: 0, t: 0.5, x: 0, z: 0, distance: 2 }),
  rise: () => 0,
  chunks: new Map([[0, { blocks: [], refs: [0, 0] }]]),
};

test("Dhaka map arrivals face into the left-hand lane on both sides of the district edge", () => {
  const local = districtArrivals(district(false), [], true);
  for (const side of [-1, 1]) {
    const p = { x: side * 2, z: 0 };
    for (const arrival of [local(p), pinArrival(atlas(false), index, p), driveArrival(atlas(false), index, p)]) {
      expect(arrival.x).toBe(p.x);
      expect(Math.cos(arrival.heading)).toBeCloseTo(-side);
    }
  }
});

test("one-way streets keep their mapped direction in either lane", () => {
  const local = districtArrivals(district(true), [], true);
  for (const x of [-2, 2]) {
    const p = { x, z: 0 };
    expect(local(p).heading).toBe(0);
    expect(pinArrival(atlas(true), index, p).heading).toBe(0);
  }
});
