import { afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck, testPlace } from "./stage-deck.mjs";

// the chase camera's sweep (deck/spatial.js streetClearance) and dhaka's threshold.
const deck = stageDeck("camera", testPlace());
afterAll(deck.dispose);
const { streetClearance } = await import(deck.path("spatial.js"));

// a car at the origin looking back along +z: a pole 3 m behind it, a median spine
// disc 4 m behind, and a building wall 9 m behind.
const district = {
  obstacles: [
    [0, 3, 0.2],
    [0.3, 4, 1.0],
  ],
  buildings: [
    [
      [-5, 9],
      [5, 9],
      [5, 20],
      [-5, 20],
    ],
  ],
};

test("thin street furniture stops the sweep only without a threshold", () => {
  const every = streetClearance(district, {});
  expect(every(0, 0, 0, 1, 7.5)).toBeLessThan(3);
  const camera = streetClearance(district, { minObstacle: 1.25 });
  // the pole and the median spine are passed; the wall still stops the camera.
  expect(camera(0, 0, 0, 1, 7.5)).toBeCloseTo(7.5);
  expect(camera(0, 0, 0, 1, 12)).toBeCloseTo(9 - 0.34, 1);
});

test("dhaka's camera threshold clears its poles, trees, rails and median spines", () => {
  const location = readFileSync(join(import.meta.dir, "location.js"), "utf8");
  const min = +location.match(/cameraObstacleMin: ([\d.]+)/)[1];
  const streetscape = readFileSync(join(import.meta.dir, "streetscape.py"), "utf8");
  expect(+streetscape.match(/^POLE_RADIUS = ([\d.]+)/m)[1]).toBeLessThan(min);
  // median spines are at most 1 m (streetscape.build), trees 0.22 m (build.py).
  expect(streetscape).toMatch(/max\(0\.25, min\(gap \/ 2 - 0\.1, 1\.0\)\)/);
  expect(1.0).toBeLessThan(min);
  const camera = readFileSync(join(import.meta.dir, "../../deck/camera.js"), "utf8");
  expect(camera).toContain("minObstacle: place.cameraObstacleMin ?? 0");
});
