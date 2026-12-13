import { expect, test } from "bun:test";
import { viewLimits } from "./districts.js";
import { Neighborhood, enterRadius, exitRadius } from "./neighborhood.js";

const at = (id, x, z = 0) => ({ id, pose: { x, z, carX: x, carZ: z, walking: false } });

test("peers enter within 240 m and leave beyond 270 m", () => {
  expect([enterRadius, exitRadius]).toEqual([240, 270]);
  const grid = new Neighborhood();
  grid.put(at("me", 0));
  grid.put(at("p", 250));
  expect(grid.nearby("me", [], 31)).toEqual([]);
  grid.put(at("p", 239));
  let seen = grid.nearby("me", [], 31).map(p => p.id);
  expect(seen).toEqual(["p"]);
  // between the radii a visible peer stays visible.
  grid.put(at("p", 265));
  seen = grid.nearby("me", seen, 31).map(p => p.id);
  expect(seen).toEqual(["p"]);
  grid.put(at("p", 271));
  expect(grid.nearby("me", seen, 31)).toEqual([]);
  // and has to come back inside 240 m to reappear.
  grid.put(at("p", 260));
  expect(grid.nearby("me", [], 31)).toEqual([]);
});

test("a crowd keeps only the nearest 31 on desktop and 12 on mobile", () => {
  const grid = new Neighborhood();
  grid.put(at("me", 0));
  for (let i = 1; i <= 60; i++) grid.put(at("p" + String(i).padStart(2, "0"), i * 3, (i % 2 ? 1 : -1) * 2));
  const desktop = grid.nearby("me", [], viewLimits.desktop).map(p => p.id);
  const mobile = grid.nearby("me", [], viewLimits.mobile).map(p => p.id);
  expect(desktop).toHaveLength(31);
  expect(mobile).toHaveLength(12);
  expect(desktop.at(-1)).toBe("p31");
  expect(mobile).toEqual(desktop.slice(0, 12));
});

test("a peer already shown keeps its slot against a slightly closer newcomer", () => {
  const grid = new Neighborhood();
  grid.put(at("me", 0));
  grid.put(at("old", 100));
  const first = grid.nearby("me", [], 1).map(p => p.id);
  expect(first).toEqual(["old"]);
  grid.put(at("new", 95));
  expect(grid.nearby("me", first, 1).map(p => p.id)).toEqual(["old"]);
  grid.put(at("new", 80));
  expect(grid.nearby("me", first, 1).map(p => p.id)).toEqual(["new"]);
});

test("a walker is found by their parked car", () => {
  const grid = new Neighborhood();
  grid.put(at("me", 0));
  grid.put({ id: "w", pose: { x: 600, z: 0, carX: 100, carZ: 0, walking: true } });
  expect(grid.nearby("me", [], 31).map(p => p.id)).toEqual(["w"]);
  grid.remove("w");
  expect(grid.nearby("me", [], 31)).toEqual([]);
});
