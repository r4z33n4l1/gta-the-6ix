import { expect, test } from "bun:test";
import { inflateSync } from "node:zlib";
import dhaka from "./dhaka.json";

// the survey stores metres south and east of gulshan 1 circle; the game uses south and west.
const game = ([x, y]) => [x, -y];
const [north, zmin, south, zmax] = [
  dhaka.bounds[0],
  -dhaka.bounds[3],
  dhaka.bounds[2],
  -dhaka.bounds[1],
];
const length = (points) =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
const near = (points, [x, y], radius) => points.some(([a, b]) => Math.hypot(a - x, b - y) < radius);
const area = (ring) =>
  Math.abs(ring.reduce((sum, [x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return sum + x * v - u * y;
  }, 0)) / 2;
const named = (pattern) => dhaka.roads.filter((r) => pattern.test(r.name));

test("the survey keeps the fixed gulshan frame and odbl credit", () => {
  expect(dhaka.origin).toEqual([23.7806, 90.4168]);
  expect([north, zmin, south, zmax]).toEqual([-2900, -1950, 1550, 1750]);
  expect(dhaka.attribution).toContain("© OpenStreetMap contributors");
  expect(dhaka.attribution).toContain("Open Database License");
  for (const key of ["roads", "water", "buildings", "parks", "trees", "plazas", "pedestrian", "pois", "parts", "paths"])
    expect(Array.isArray(dhaka[key])).toBe(true);
});

test("streets are directed, laned and named in english with bengali kept", () => {
  expect(dhaka.roads.length).toBeGreaterThan(800);
  const total = dhaka.roads.reduce((sum, r) => sum + length(r.points), 0);
  expect(total).toBeGreaterThan(150000);
  for (const r of dhaka.roads) {
    expect(typeof r.one).toBe("boolean");
    expect(r.lanes).toBeGreaterThanOrEqual(1);
    expect(r.width).toBeGreaterThanOrEqual(3.5);
    expect(r.width).toBeLessThanOrEqual(30);
    expect(r.name).toMatch(/^[\x00-ɏ‘-”–—]+$/);
    expect(r.points.length).toBeGreaterThanOrEqual(2);
  }
  expect(dhaka.roads.some((r) => r.one)).toBe(true);
  expect(dhaka.roads.filter((r) => r.bn).length).toBeGreaterThan(50);
  for (const r of dhaka.roads.filter((r) => r.bn)) expect(r.bn).toMatch(/[ঀ-৿]/);
});

test("gulshan avenue meets gulshan 1 circle at the origin", () => {
  const avenue = named(/Gulshan Avenue/);
  expect(avenue.length).toBeGreaterThan(0);
  expect(avenue.reduce((sum, r) => sum + length(r.points), 0)).toBeGreaterThan(1500);
  expect(avenue.some((r) => near(r.points, [0, 0], 120))).toBe(true);
  // several distinct streets converge on the circle.
  const circle = new Set(dhaka.roads.filter((r) => near(r.points, [0, 0], 90)).map((r) => r.name));
  expect(circle.size).toBeGreaterThanOrEqual(3);
});

test("banani road 11 runs west from the banani bridge inside the frame", () => {
  // banani's road 11 keeps its bengali name and spans from the lake to kamal ataturk avenue.
  const road = named(/^Road 11$/).filter((r) => r.bn === "সড়ক ১১" && r.points.every(([, y]) => y < -500));
  expect(road.length).toBeGreaterThan(0);
  const west = road.flatMap((r) => r.points.map(game).map(([, z]) => z));
  expect(Math.max(...west) - Math.min(...west)).toBeGreaterThan(900);
  for (const r of road)
    for (const [x, z] of r.points.map(game)) {
      expect(x).toBeGreaterThan(north);
      expect(x).toBeLessThan(south);
      expect(z).toBeGreaterThan(zmin);
      expect(z).toBeLessThan(zmax);
    }
  expect(dhaka.roads.some((r) => r.name === "Banani Bridge")).toBe(true);
});

test("gulshan lake is open water between gulshan and banani", () => {
  expect(dhaka.water.length).toBeGreaterThan(0);
  const big = dhaka.water.filter((ring) => area(ring) > 20000);
  expect(big.length).toBeGreaterThan(0);
  const lake = big.reduce((sum, ring) => sum + area(ring), 0);
  expect(lake).toBeGreaterThan(300000);
  // the lake runs north–south west of gulshan avenue.
  expect(big.some((ring) => ring.some(([x, y]) => x < -500 && y < -300))).toBe(true);
});

test("scenery stays compact and within the scenery margin", () => {
  expect(dhaka.buildings.length).toBeGreaterThan(3000);
  expect(dhaka.buildings.length).toBeLessThan(60000);
  const ids = new Set(dhaka.buildings.map((b) => b.id));
  expect(ids.size).toBe(dhaka.buildings.length);
  for (const b of dhaka.buildings) {
    expect(b.points.length).toBeGreaterThanOrEqual(3);
    expect(b.height).toBeGreaterThan(0);
  }
  expect(dhaka.parks.length).toBeGreaterThan(10);
  expect(dhaka.trees.length + dhaka.parks.length).toBeGreaterThan(20);
  const [n, w, s, e] = dhaka.bounds;
  for (const t of dhaka.trees) {
    expect(t[0]).toBeGreaterThanOrEqual(n);
    expect(t[0]).toBeLessThanOrEqual(s);
    expect(t[1]).toBeGreaterThanOrEqual(w);
    expect(t[1]).toBeLessThanOrEqual(e);
  }
  expect(Bun.file(new URL("./dhaka.json", import.meta.url)).size).toBeLessThan(12_000_000);
});

test("open buildings fills unmapped footprints without covering osm ones", () => {
  const added = dhaka.buildings.filter((b) => b.footprint === "openbuildings");
  expect(added.length).toBeGreaterThan(1000);
  expect(dhaka.attribution).toContain("Google Open Buildings v3");
  for (const b of added) {
    expect(b.id).toBeGreaterThanOrEqual(9e12);
    expect(["measured", "estimate"]).toContain(b.source);
    expect(area(b.points)).toBeGreaterThan(20);
  }
  expect(new Set(dhaka.buildings.map((b) => b.id)).size).toBe(dhaka.buildings.length);
  // most heights are measured, and the gulshan lake park amphitheatre stays low.
  const measured = dhaka.buildings.filter((b) => b.source === "measured").length;
  expect(measured / dhaka.buildings.length).toBeGreaterThan(0.5);
  expect(dhaka.buildings.find((b) => b.id === 538979498).height).toBeLessThan(4);
});

test("overture fills the last gaps and worldcover marks the tree canopy", () => {
  const overture = dhaka.buildings.filter((b) => b.footprint === "overture");
  expect(overture.length).toBeGreaterThan(200);
  for (const b of overture) expect(b.id).toBeGreaterThanOrEqual(9.5e12);
  expect(dhaka.attribution).toContain("Overture");
  expect(dhaka.attribution).toContain("WorldCover");
  const cover = dhaka.treeCover;
  expect(cover.cell).toBe(10);
  const mask = inflateSync(Buffer.from(cover.mask, "base64"));
  expect(mask.length).toBe(cover.rows * cover.cols);
  const trees = mask.reduce((n, v) => n + v, 0);
  // gulshan and banani are leafy: about a seventh of the extent is canopy.
  expect(trees / mask.length).toBeGreaterThan(0.08);
  expect(trees / mask.length).toBeLessThan(0.3);
});
