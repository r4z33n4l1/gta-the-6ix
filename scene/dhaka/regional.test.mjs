import { afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck, testPlace } from "./stage-deck.mjs";

// dhaka's regional dressing runs flat in deck/ beside three.js and facades.js.
const deck = stageDeck("regional", testPlace());
afterAll(deck.dispose);
const T = await import(deck.path("three.js"));
const R = await import(deck.path("regional.js"));

test("the regional boxes' material rewrites the map, roughness and emissive stages", () => {
  const { material, windows, colors } = R.regionalCladding();
  expect(material.map).toBeTruthy();
  expect(material.emissiveMap).toBeTruthy();
  expect(colors.length).toBeGreaterThan(8);
  const shader = {
    uniforms: {},
    vertexShader: "void main() {\n#include <uv_vertex>\n}",
    fragmentShader:
      "void main() {\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n}",
  };
  material.onBeforeCompile(shader);
  expect(shader.uniforms.dkNight).toBe(windows);
  expect(shader.vertexShader).toContain("vDkType");
  expect(shader.fragmentShader).not.toContain("#include <map_fragment>");
  expect(shader.fragmentShader).toContain("textureGrad(map");
  expect(shader.fragmentShader).toContain("dkNight");
  // world.js sets the night level through the same uniform.
  windows.value = 1;
  expect(shader.uniforms.dkNight.value).toBe(1);
});

test("the shared regional code only takes the hooks when a city gives them", () => {
  const roads = readFileSync(join(import.meta.dir, "../editions/world/roads.js"), "utf8");
  expect(roads).toContain("place.regionalCladding?.()");
  expect(roads).toContain("custom?.material ?? facade()");
  const world = readFileSync(join(import.meta.dir, "../editions/world/world.js"), "utf8");
  expect(world).toContain("place.regionalDressing?.(");
});

test("near chunks get roof tanks, stair huts, poles and wires; far ones are freed", () => {
  // one 560 m chunk: a 6 m local road running south, a tall and a short box beside it.
  const roadsData = [["Local road", 6, 0, 0, [10, 100, 400, 100]]];
  const blocks = [
    [200, 120, 14, 18, 24, 0],
    [260, 80, 12, 12, 4, 0],
  ];
  const chunks = new Map([[0, { id: 0, i: 0, j: 0, refs: [0, 0], blocks }]]);
  const index = { chunks, gap: () => 100 };
  const scene = new T.Scene();
  const dressing = R.regionalDressing({ scene, data: { roads: roadsData }, height: () => 0, roads: index });
  dressing.update({ x: 200, z: 100 }, null);
  const group = scene.getObjectByName("dhaka-regional-dressing");
  const meshes = group.children;
  const instanced = meshes.filter((m) => m.isInstancedMesh);
  // the tall box: a hut and tanks on its roof at 24 m; the 4 m box carries none.
  const roofs = instanced.filter((m) => m.geometry.attributes.position && m.count && !m.material.vertexColors);
  const m = new T.Matrix4();
  const ys = [];
  for (const mesh of roofs) for (let i = 0; i < mesh.count; i++) ys.push((mesh.getMatrixAt(i, m), m.elements[13]));
  expect(ys.length).toBeGreaterThan(1);
  expect(ys.every((y) => y > 23.9 || y < 0.5)).toBe(true);
  // poles every 31 m along 390 m of road, off the road edge, and a ribbon of wires.
  const poles = instanced.find((m) => m.material.vertexColors);
  expect(poles.count).toBeGreaterThan(8);
  for (let i = 0; i < poles.count; i++) {
    poles.getMatrixAt(i, m);
    expect(Math.abs(m.elements[14] - 100)).toBeGreaterThan(3);
  }
  expect(meshes.some((mesh) => mesh.userData.wires)).toBe(true);
  // the camera leaves: the chunk's meshes go.
  dressing.update({ x: 5000, z: 5000 }, null);
  expect(group.children.length).toBe(0);
  dressing.dispose();
  expect(scene.children).not.toContain(group);
});
