// the one water query (deck/water-physics.js), its rust twin's data, and the
// daytime swimmers. see water-physics.md.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AREAS, DECKS, PROBE, SITES } from "./deck/water-areas.js";
import {
  BRIDGE,
  CAR_FLOAT,
  DIVE,
  DRY,
  JETTY,
  KINDS,
  SETTLE,
  SHORE,
  SLOPE,
  SWIM,
  carSink,
  deepest,
  floodDepth,
  makeWater,
  parseFloods,
  parseWaterPose,
  waterAt,
} from "./deck/water-physics.js";
import { createSwimmers, swimmingWeather } from "./deck/swimmers.js";
import { jetties } from "./deck/water-routes.js";
import { rustData } from "./water/rust.mjs";

const here = import.meta.dir;
const flat = (points) => points.flat();
const square = { id: "a", name: "A", kind: "lake", surface: -0.85, depth: 3, flow: [0, 0], box: [0, 0, 40, 40], rings: [flat([[0, 0], [40, 0], [40, 40], [0, 40]]), flat([[18, 18], [22, 18], [22, 22], [18, 22]])] };
const river = { id: "r", name: "R", kind: "river", surface: -0.12, depth: 6, flow: [0.4, 0], box: [100, 0, 200, 20], rings: [flat([[100, 0], [200, 0], [200, 20], [100, 20]])] };
const small = makeWater([square, river], [[10, -5, 10, 45, 3, BRIDGE], [30, 0, 30, 6, 2, JETTY]]);

test("a bank shelves down to the lake bottom; an island and the land are dry", () => {
  const edge = small(0.5, 30);
  expect(edge.wet).toBe(true);
  expect(edge.depth).toBeCloseTo(SHORE + SLOPE * 0.5, 6);
  expect(small(5, 8)).toMatchObject({ wet: true, depth: Math.min(3, SHORE + SLOPE * 5), surface: -0.85, kind: "lake", deck: 0, area: "a" });
  expect(small(20, 20)).toBe(DRY);
  expect(small(-1, 30)).toBe(DRY);
});

test("decks: a bridge and a jetty over the water, open water beside them", () => {
  expect(small(10.5, 30).deck).toBe(BRIDGE);
  expect(small(30, 3).deck).toBe(JETTY);
  expect(small(5, 30).deck).toBe(0);
});

test("a river carries a swimmer, fastest in its deep middle", () => {
  const middle = small(150, 10),
    shallow = small(150, 1);
  expect(middle.kind).toBe("river");
  expect(middle.flow[0]).toBeGreaterThan(shallow.flow[0]);
  expect(shallow.flow[0]).toBeGreaterThan(0);
  expect(middle.flow[1]).toBe(0);
});

test("street floods read the hazards string exactly as hazards.rs does", () => {
  const floods = parseFloods("f,60,60,20,0.8;b,0,0,3");
  expect(floods).toEqual([{ x: 60, z: 60, r: 20, level: 0.8 }]);
  expect(floodDepth(floods, 60, 60)).toBe(0.8);
  const mid = floodDepth(floods, 70, 60);
  expect(mid).toBeGreaterThan(0.3);
  expect(mid).toBeLessThan(0.8);
  expect(small(60, 60, floods)).toMatchObject({ wet: true, kind: "flood", depth: 0.8, surface: 0.8, deck: 0 });
  // a lake is deeper than any flood over it.
  expect(small(5, 8, parseFloods("f,5,8,10,1")).kind).toBe("lake");
  for (const bad of ["f,1,2,3", "x,1,2,3,4", "f,1,2,3,nan"]) expect(parseFloods(bad)).toEqual([]);
});

test("the real data: lakes, ponds and the river where they are mapped", () => {
  expect(AREAS.length).toBeGreaterThan(40);
  expect(new Set(AREAS.map((a) => a.kind))).toEqual(new Set(["lake", "river", "pond"]));
  expect(AREAS.some((a) => a.name === "Hatirjheel Lake")).toBe(true);
  expect(AREAS.some((a) => a.name === "Gulshan Lake Park")).toBe(true);
  // the buriganga at sadarghat runs downstream.
  const sadarghat = jetties.find((j) => j.id === "sadarghat").berth;
  const buriganga = waterAt(sadarghat[0] + 40, sadarghat[1] + 40);
  expect(buriganga.kind).toBe("river");
  expect(Math.hypot(...buriganga.flow)).toBeGreaterThan(0.05);
  // every berth is on water, and every jetty a deck to climb out onto.
  for (const j of jetties) expect(waterAt(...j.berth).deck).toBe(JETTY);
  for (const [x1, z1, x2, z2, half, kind] of DECKS) {
    expect([BRIDGE, JETTY]).toContain(kind);
    expect(half).toBeGreaterThan(1);
    expect(Math.hypot(x2 - x1, z2 - z1)).toBeLessThan(1500);
  }
});

test("the road and foot bridges carry walkers and cars over the water", () => {
  const bridges = DECKS.filter((d) => d[5] === BRIDGE);
  expect(bridges.length).toBeGreaterThan(20);
  // along every bridge, the water underneath reads as a deck.
  for (const [ax, az, bx, bz] of bridges)
    for (const t of [0.25, 0.5, 0.75]) {
      const w = waterAt(ax + (bx - ax) * t, az + (bz - az) * t);
      expect(!w.wet || w.deck >= BRIDGE).toBe(true);
    }
});

test("the probe is a dry street facing open swimming water", () => {
  const [x, z, h] = PROBE;
  expect(waterAt(x, z).wet).toBe(false);
  const ahead = [];
  for (let t = 0; t < 30; t++) ahead.push(waterAt(x + Math.sin(h) * t, z - Math.cos(h) * t));
  const first = ahead.findIndex((w) => w.wet);
  expect(first).toBeGreaterThan(0);
  expect(ahead.slice(first).every((w) => w.wet && !w.deck)).toBe(true);
  expect(ahead.at(-1).depth).toBeGreaterThanOrEqual(SWIM);
});

test("rust gets the very same numbers (water-data.rs) and gives the same answers", () => {
  expect(readFileSync(join(here, "water-data.rs"), "utf8")).toBe(rustData({ areas: AREAS, decks: DECKS, probe: PROBE }));
  // water-tests.rs checks rust against these rows; the deck must give them too.
  const rows = readFileSync(join(here, "water/parity.csv"), "utf8").trim().split("\n").slice(1);
  expect(rows.length).toBeGreaterThan(300);
  let wet = 0;
  for (const row of rows) {
    const [x, z, isWet, depth, surface, kind, deck] = row.split(",").map(Number);
    const w = waterAt(x, z);
    expect(w.wet).toBe(isWet === 1);
    expect(Math.abs(w.depth - depth)).toBeLessThan(1e-3);
    if (!w.wet) continue;
    wet++;
    expect(w.surface).toBe(surface);
    expect(KINDS.indexOf(w.kind)).toBe(kind);
    expect(w.deck).toBe(deck);
  }
  expect(wet).toBeGreaterThan(100);
  // a city without water ships the empty data file.
  const empty = readFileSync(join(here, "../../logic/src/water_data.rs"), "utf8");
  expect(empty).toContain("pub const AREAS: &[(u8, f32, f32, [f32; 2], [f32; 4], &[&[[f32; 2]]])] = &[];");
});

test("the deck reads rust's water readout", () => {
  expect(parseWaterPose("")).toBe(null);
  expect(parseWaterPose("1,0.50,-0.120,2.40,0,0.00,-0.120,3")).toEqual({
    swimming: true, dive: 0.5, surface: -0.12, depth: 2.4, kind: "lake", sunk: 0, carSurface: -0.12, splashes: 3,
  });
  expect(parseWaterPose("0,0.00,0.400,0.40,3,0.00,0.400,0").kind).toBe("flood");
  expect(parseWaterPose("1,2")).toBe(null);
  // a car floats, then settles with its roof awash; never deeper than that.
  expect(carSink(0)).toBe(0);
  expect(carSink(1)).toBeLessThan(carSink(5));
  expect(carSink(SETTLE)).toBe(carSink(60));
  expect(carSink(SETTLE)).toBeLessThan(1.3);
  expect(deepest(3)).toBe(1);
  expect(deepest(0.45 + DIVE / 2)).toBeCloseTo(0.5, 6);
  expect(CAR_FLOAT).toBeLessThan(SWIM);
});

test("a city build's district water matches the dataset", () => {
  const output = process.env.DHAKA_OUTPUT;
  const path = output && join(output, "deck/district.json");
  if (!path || !existsSync(path)) return;
  const district = JSON.parse(readFileSync(path, "utf8"));
  const area = (r) => Math.abs(r.reduce((a, [x1, z1], i) => {
    const [x2, z2] = r[(i + 1) % r.length];
    return a + x1 * z2 - x2 * z1;
  }, 0)) / 2;
  const built = district.water.reduce((n, r) => n + area(r), 0);
  const ours = AREAS.filter((a) => a.id.startsWith("core-")).reduce((n, a) => {
    const r = [];
    for (let i = 0; i < a.rings[0].length; i += 2) r.push([a.rings[0][i], a.rings[0][i + 1]]);
    return n + area(r);
  }, 0);
  expect(Math.abs(ours - built) / built).toBeLessThan(0.03);
});

test("daytime swimmers stay on the surface, in deep open water, and keep clear of boats", () => {
  const swimmers = createSwimmers();
  const site = SITES.find((s) => s.id === "gulshan-lake-park");
  const eye = { x: site.x, z: site.z + 30 };
  const boat = { x: site.x + 6, z: site.z, dx: 0, dz: 1 };
  let list = [];
  let closest = Infinity;
  for (let i = 0; i < 20 * 120; i++) {
    list = swimmers.step(1 / 20, { eye, hour: 10, boats: i > 1200 ? [boat] : [] });
    for (const s of list) {
      const w = waterAt(s.x, s.z);
      expect(w.wet && !w.deck).toBe(true);
      expect(w.depth).toBeGreaterThanOrEqual(SWIM);
      expect(s.y).toBe(w.surface);
      expect(s.swim.dive).toBe(0);
      if (i > 1800) closest = Math.min(closest, Math.hypot(s.x - boat.x, s.z - boat.z));
    }
  }
  expect(list.length).toBe(site.count);
  // they moved, and they swim away from a boat that comes close.
  expect(list.some((s) => s.swim.motion > 0.3)).toBe(true);
  expect(closest).toBeGreaterThan(8);
  // the same steps give the same swimmers.
  const again = createSwimmers();
  let replay = [];
  for (let i = 0; i < 200; i++) replay = again.step(1 / 20, { eye, hour: 10 });
  const first = createSwimmers();
  let base = [];
  for (let i = 0; i < 200; i++) base = first.step(1 / 20, { eye, hour: 10 });
  expect(replay.map((s) => [s.x, s.z])).toEqual(base.map((s) => [s.x, s.z]));
});

test("nobody swims at night, in a monsoon storm or far from the lakes", () => {
  const swimmers = createSwimmers();
  const site = SITES[0];
  const eye = { x: site.x, z: site.z };
  expect(swimmers.step(0.05, { eye, hour: 21 })).toEqual([]);
  expect(swimmers.step(0.05, { eye, hour: 11, raining: true })).toEqual([]);
  expect(swimmers.step(0.05, { eye: { x: site.x + 2000, z: site.z }, hour: 11 })).toEqual([]);
  expect(swimmers.step(0.05, { eye, hour: 11 }).length).toBe(site.count);
  expect(swimmingWeather({ hour: 6 })).toBe(false);
  expect(swimmingWeather({ hour: 16 })).toBe(true);
  // every site has swimming water at its centre.
  for (const s of SITES) expect(waterAt(s.x, s.z).depth).toBeGreaterThanOrEqual(SWIM);
});
