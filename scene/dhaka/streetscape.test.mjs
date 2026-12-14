import { afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck, testPlace } from "./stage-deck.mjs";

// the streetscape runs flat in deck/ beside three.js and surfaces.js.
const deck = stageDeck("streetscape", testPlace());
afterAll(deck.dispose);
const T = await import(deck.path("three.js"));
const S = await import(deck.path("streetscape.js"));
const python = readFileSync(join(import.meta.dir, "streetscape.py"), "utf8");

// a 10 m median fence running south, a guard rail, a promenade rail, two
// bollards, a nose delineator, a police box, a shrub, a canna and a bridge.
const sample = {
  rails: [
    { kind: "median", points: [[0, 0], [10, 0]] },
    { kind: "guard", points: [[0, 5], [4, 5], [4, 9]] },
    { kind: "promenade", points: [[20, 0], [26, 0]] },
  ],
  items: [
    ["bollard", 1, 1, 0],
    ["bollard", 2, 1, 0],
    ["delineator", 3, 1, 0],
    ["policebox", 6, 6, 1.2],
  ],
  shrubs: [
    [0.5, 0.29, 0.3, 0],
    [30, -1.2, 2, 1],
  ],
  bridges: [{ name: "test", deck: 5.9, spans: [[[40, 0], [40, 20]]], stairs: [[40, 0, 51, 0]] }],
};

test("rails become posts, rails and bar panels, one panel per ~2 m", () => {
  const tiles = [...S.layout(sample).values()];
  const sum = (key) => tiles.reduce((n, t) => n + t[key].length, 0);
  // 10 m: 5 panels and 6 posts; 4 m + 4 m: 2 + 2 panels, 5 posts; 6 m promenade: 3 panels, 4 posts.
  expect(sum("panels")).toBe(5 + 4);
  expect(sum("posts")).toBe(6 + 5 + 4);
  // the promenade rail is two tubes and no panel.
  expect(sum("rails")).toBe(5 + 4 + 3 * 2);
  expect(sum("bollards")).toBe(2);
  expect(sum("noses")).toBe(1);
  expect(sum("shrubs")).toBe(2);
  expect(sum("flowers")).toBe(1);
  // the median fence stands on the kerb, the guard rail on the footpath.
  const posts = tiles.flatMap((t) => t.posts);
  expect(posts.find((p) => p[2] === 0 && p[0] === 0)[1]).toBeCloseTo(S.RAILS.median[2]);
  expect(posts.find((p) => p[2] === 5)[1]).toBeCloseTo(S.RAILS.guard[2]);
});

test("the deck loads streetscape.json, builds tiles near the camera, frees far ones and disposes", async () => {
  const url = "data:application/json," + encodeURIComponent(JSON.stringify(sample));
  const scene = new T.Scene();
  const street = S.addStreetscape(scene, url);
  await street.ready;
  // the police box and the overbridge are baked into one mesh per material
  // (concrete, white, blue, glass, red, steel, bridge mesh and stairs).
  expect(street.group.children.filter((m) => m.isGroup).length).toBe(0);
  const fixed = street.group.children.filter((m) => m.isMesh && !m.isInstancedMesh);
  expect(fixed.length).toBe(8);
  // no tile is built until the camera comes near.
  expect(street.group.children.filter((m) => m.isInstancedMesh).length).toBe(0);
  const camera = new T.PerspectiveCamera();
  camera.position.set(0, 2, 0);
  camera.updateMatrixWorld();
  // one tile a frame.
  for (let i = 0; i < 4; i++) scene.onBeforeRender(null, scene, camera);
  const instanced = street.group.children.filter((m) => m.isInstancedMesh);
  expect(instanced.length).toBeGreaterThanOrEqual(7);
  // a bollard is one draw: its yellow band is painted into the same geometry.
  expect(instanced.filter((m) => m.material.vertexColors).length).toBe(2);
  expect(instanced.every((m) => m.visible)).toBe(true);
  camera.position.set(5000, 2, 5000);
  camera.updateMatrixWorld();
  scene.onBeforeRender(null, scene, camera);
  // far past its reach, a tile gives its instances back.
  expect(street.group.children.filter((m) => m.isInstancedMesh).length).toBe(0);
  street.dispose();
  expect(scene.children).not.toContain(street.group);
});

test("utility poles: runs become poles and a ribbon mesh of wires, with service drops", async () => {
  const wires = [[0, 0, 0, 30, 1, 60, 0, 90, 0, 120, 1, 150, 0, 180]];
  const drops = [[0, 1, 4, 5.2, 30], [0, 6, 4, 6, 180]];
  const tiles = [...S.layout({ wires, drops }).values()];
  const runs = tiles.flatMap((t) => t.runs);
  // seven poles in pieces of six that share their end pole: 6 + 2.
  expect(runs.map(([points]) => points.length / 2)).toEqual([6, 2]);
  expect(runs[0][1]).toEqual([[1, 4, 5.2, 30]]);
  expect(runs[1][1]).toEqual([[1, 4, 6, 180]]);
  const url = "data:application/json," + encodeURIComponent(JSON.stringify({ wires, drops }));
  const scene = new T.Scene();
  const street = S.addStreetscape(scene, url);
  await street.ready;
  const camera = new T.PerspectiveCamera();
  camera.position.set(2, 2, 60);
  camera.updateMatrixWorld();
  for (let i = 0; i < 4; i++) scene.onBeforeRender(null, scene, camera);
  const poles = street.group.children.filter((m) => m.isInstancedMesh && m.material.vertexColors);
  expect(poles.reduce((n, m) => n + m.count, 0)).toBe(8);
  const ribbons = street.group.children.filter((m) => m.userData.wires);
  expect(ribbons.length).toBeGreaterThan(0);
  const y = ribbons[0].geometry.attributes.position.array.filter((_, i) => i % 3 === 1);
  // every wire hangs between the street and the pole tops.
  expect(Math.min(...y)).toBeGreaterThan(2);
  expect(Math.max(...y)).toBeLessThan(9.2);
  street.dispose();
});

test("the bake and the deck agree on the kerb, and no pond is sunk without its bank model", () => {
  // a sunk pond needs a landmark model's sloped bank; the district has none.
  expect(python).toMatch(/^PONDS = Polygon\(\)/m);
  const kerb = +python.match(/^KERB = ([\d.]+)/m)[1];
  expect(S.RAILS.median[2]).toBeCloseTo(kerb - 0.03, 2);
});

test("tree species stay in step with deck/trees.js", () => {
  const species = python.match(/^GENERIC, RAIN, PALM, FLAME = (\d), (\d), (\d), (\d)/m).slice(1).map(Number);
  expect(species).toEqual([0, 1, 2, 3]);
  const trees = readFileSync(join(import.meta.dir, "../../deck/trees.js"), "utf8");
  expect(trees).toMatch(/kind === 2\)/);
  expect(trees).toMatch(/kind === 1\)/);
  expect(trees).toMatch(/kind === 3\)/);
});
