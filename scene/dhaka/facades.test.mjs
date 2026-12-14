import { afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck, testPlace } from "./stage-deck.mjs";

// the facade kit runs flat in deck/ beside three.js and surfaces.js.
const deck = stageDeck("facades", testPlace());
afterAll(deck.dispose);
const T = await import(deck.path("three.js"));
const F = await import(deck.path("facades.js"));
const python = readFileSync(join(import.meta.dir, "facades.py"), "utf8");

test("the deck and the build share the texture grid and typologies", () => {
  const block = python.match(/^GRID = \{([\s\S]*?)^\}/m)[1];
  const grid = Object.fromEntries(
    [...block.matchAll(/"(\w+)": \((\d+), (\d+)\)/g)].map(([, name, bays, rows]) => [name, [+bays, +rows]]),
  );
  expect(grid).toEqual(F.GRID);
  const types = [...python.match(/^TYPES = \(([\s\S]*?)\)/m)[1].matchAll(/"([\w-]+)"/g)].map((m) => m[1]);
  expect(types).toEqual(F.TYPES);
  expect(types).toHaveLength(7);
  const flags = python.match(/^BALCONY, GRILL, GLAZED, TANK, HUT, SHOPS, SETBACK = /m);
  expect(flags).toBeTruthy();
  expect(Object.values(F.FLAGS)).toEqual([1, 2, 4, 8, 16, 32, 64]);
});

test("the deck and the build share the special facades and the footpath finish", () => {
  const ground = [...python.match(/^GROUND = \(([\s\S]*?)\)/m)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  expect(ground).toEqual(F.GROUND);
  expect(python).toMatch(/^LED, FINS, BRONZE, CLAD, FRAME, CANOPY, ONE_SCREEN = /m);
  expect(Object.values(F.SPECIAL)).toEqual([1, 2, 4, 8, 16, 32, 64]);
});

test("every facade material is drawn here, tinted by vertex colour and lit at night", () => {
  const settings = F.facadeMaterials({});
  expect(Object.keys(settings)).toEqual([...F.MATERIALS, ...F.GROUND]);
  for (const name of F.MATERIALS) {
    const value = settings[name];
    expect(value.vertexColors).toBe(true);
    expect(value.map).toBeTruthy();
    expect(value.emissiveMap).toBeTruthy();
    // led screens shine by day too; every other wall lights only at night.
    if (name === "dk_led") expect(value.emissiveIntensity).toBeGreaterThan(0.5);
    else expect(value.emissiveIntensity).toBe(0);
  }
  // the footpath finish has no vertex colours and wins the depth test over the plain footpath.
  for (const name of F.GROUND) {
    expect(settings[name].vertexColors).toBeFalsy();
    expect(settings[name].map).toBeTruthy();
    expect(settings[name].polygonOffset).toBe(true);
  }
});

// a 6-storey apartment block, 12 m square, with its street face on the north (x = 0).
// facades.py turns every ring counter-clockwise in survey (south, east) metres,
// which runs (0,0) (12,0) (12,-12) (0,-12) in world (south, west).
const record = [
  101, 1, 5, 3.05, 3.0, 18.25, 3.0, 1, 0, 0xece5d3, 0x3f7f8c, 1 | 2 | 8 | 16, 6, -5, 144,
  [
    [0, -12, 0, 0, 0, 3, 4, 1, 8],
    [0, -12, 0, 0, 3, 18.25, 4, 1, 0],
  ],
];

test("an apartment block gets balconies, grills, slab edges, ac units, a stair hut and a tank", () => {
  const put = { slab: [], grill: [], ac: [], tank: [], dome: [] };
  F.details(record, (kind, x, y, z, dx, dz, sx, sy, sz) => put[kind].push({ x, y, z, dx, dz, sx, sy, sz }));
  // columns 1..4 from phase 1: balcony, window, jali, window over 5 storeys (a roof
  // railing may stand over the parapet).
  expect(put.grill.filter((g) => g.y < 18.25).length).toBe(5 + 2 * 5);
  expect(put.ac.length).toBeGreaterThan(0);
  expect(put.tank.length).toBeGreaterThanOrEqual(1);
  // details sit outside the face (x = 0 runs along z; the footprint is at x > 0).
  for (const item of [...put.slab, ...put.grill, ...put.ac].filter((p) => p.y < 18)) expect(item.x).toBeLessThan(0.01);
  // the tank stands on the stair hut, on the roof.
  expect(put.tank[0].y).toBeGreaterThan(18.25 + 2.7);
});

test("a house drawn in one piece gets a sunshade over every window from the ground up", () => {
  const house = [7, 3, 1, 3.2, 3.2, 6.4, 3.3, 0, 0, 0xe6dcc3, 0x4f6f82, 2 | 8, 5, -5, 100, [[0, -10, 0, 0, 0, 6.4, 3, 1, 1]]];
  const shades = [];
  F.details(house, (kind, x, y, z, dx, dz, sx, sy) => kind === "slab" && sy < 0.1 && shades.push(y));
  expect(shades).toHaveLength(6);
  expect(Math.min(...shades)).toBeGreaterThan(2);
  expect(Math.min(...shades)).toBeLessThan(3.2);
});

test("instanced tiles load from facades.json, build near the camera and light at night", async () => {
  const body = JSON.stringify({ buildings: [record] });
  const url = "data:application/json," + encodeURIComponent(body);
  const scene = new T.Scene();
  const wall = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ name: "dk_resi" }));
  scene.add(wall);
  globalThis.requestIdleCallback = (f) => f();
  const facades = F.addFacades(scene, url);
  await F.facadeData();
  const camera = new T.PerspectiveCamera();
  camera.position.set(0, 2, 30);
  camera.updateMatrixWorld();
  scene.onBeforeRender(null, scene, camera);
  const meshes = facades.group.children;
  expect(meshes.map((m) => m.name).sort()).toEqual(
    ["dhaka-facade-ac", "dhaka-facade-grill", "dhaka-facade-slab", "dhaka-facade-tank"].sort(),
  );
  expect(meshes.every((m) => m.visible)).toBe(true);
  const built = meshes.map((m) => [m.name, m.count, [...m.instanceMatrix.array]]);
  const freed = F.facadeStats.freed;
  camera.position.set(4000, 2, 4000);
  camera.updateMatrixWorld();
  scene.onBeforeRender(null, scene, camera);
  expect(meshes.every((m) => !m.visible)).toBe(true);
  // far past its reach the tile gives its instances back...
  expect(facades.group.children.length).toBe(0);
  expect(F.facadeStats.freed).toBe(freed + 1);
  // ...and coming back builds the same details again.
  camera.position.set(0, 2, 30);
  camera.updateMatrixWorld();
  scene.onBeforeRender(null, scene, camera);
  expect(facades.group.children.map((m) => [m.name, m.count, [...m.instanceMatrix.array]])).toEqual(built);
  facades.update(1);
  expect(wall.material.emissiveIntensity).toBeGreaterThan(0.5);
  expect(await F.signBands(101)).toEqual([]);
  facades.dispose();
});

test("shop fronts expose fascia bands for the signage pass, per face and floor", () => {
  // a 4-storey shop podium on the north side of its street (x = 0 face, facing north).
  const podium = [9, 2, 3, 3.4, 4.2, 14.4, 3.2, 0, 0, 0xe8e6e1, 0xc8102e, 32, 6, -6, 144, [
    [0, -12, 0, 0, 0, 4.2, 4, 1, 7],
    [0, -12, 0, 0, 4.2, 14.4, 4, 1, 2],
  ]];
  const bands = F.bandsOf(podium);
  expect(bands.map((b) => b.floor)).toEqual([1, 2, 3]);
  for (const band of bands) {
    expect(band).toMatchObject({ id: 9, face: 0, facing: "N", normal: [-1, 0] });
    expect(band.a[0]).toBeCloseTo(-0.06);
    expect(band.width).toBeCloseTo(11.4);
    expect(band.top).toBeGreaterThan(band.bottom);
  }
  expect(bands[0].top).toBeCloseTo(4.02);
  expect(bands[0].bottom).toBeCloseTo(3.1);
  // no shops flag, no bands.
  expect(F.bandsOf(record)).toEqual([]);
});

test("landmark towers wear the facade kit: glass walls get windows and night lights", async () => {
  const L = await import(deck.path("landmarks.js"));
  for (const { kind, grid } of Object.values(L.FACADES)) expect(grid).toEqual(F.GRID[kind]);
  const scene = new T.Scene();
  const landmarks = L.addLandmarks(scene, { facadeMaterial: F.facadeMaterial });
  const meshes = landmarks.group.children.filter((m) => m.isMesh);
  const glass = meshes.find((m) => m.name === "dhaka-landmarks-glass");
  expect(glass.geometry.attributes.uv).toBeTruthy();
  expect(glass.material.map).toBeTruthy();
  expect(glass.material.vertexColors).toBe(true);
  expect(glass.material.name).toBe("facade-dk_curtain");
  // walls are many storeys of canvas rows tall, never a flat smear.
  const v = glass.geometry.attributes.uv.array.filter((_, i) => i % 2);
  expect(Math.max(...v) - Math.min(...v)).toBeGreaterThan(4);
  // night: the facade kit's update lights the landmark windows too.
  const facades = F.addFacades(new T.Scene(), "data:application/json,%7B%22buildings%22%3A%5B%5D%7D");
  facades.update(1);
  expect(glass.material.emissiveIntensity).toBeGreaterThan(0.5);
  facades.dispose();
  landmarks.dispose();
});

test("special facades: striped fins, an exposed frame and a deep canopy in the accent colours", () => {
  // a glass tower, street face on x = 0, with fins (special 2) red and white, and a canopy (32).
  const tower = [55, 0, 10, 3.8, 4.6, 42.6, 1.5, 0, 0, 0x9fc4d8, 0xd8344a, 4 | 32, 6, -6, 144,
    [[0, -12, 0, 0, 0, 4.6, 8, 1, 7], [0, -12, 0, 0, 4.6, 42.6, 8, 1, 4]], 2 | 32, 0xd8344a, 0xffffff];
  const slabs = [];
  F.details(tower, (kind, x, y, z, dx, dz, sx, sy, sz, colour) => kind === "slab" && slabs.push({ x, y, sx, sy, sz, colour }));
  const fins = slabs.filter((s) => s.sy > 30);
  expect(fins.length).toBeGreaterThan(3);
  expect(new Set(fins.map((f) => f.colour.getHex()))).toEqual(new Set([0xd8344a, 0xffffff]));
  for (const fin of fins) expect(fin.x).toBeLessThan(0);
  const canopy = slabs.find((s) => s.sz > 3);
  expect(canopy).toBeTruthy();
  expect(canopy.colour.getHex()).toBe(0xd8344a);
  // a podium with a frame (16): columns and a beam per storey over its upper face.
  const podium = [56, 2, 4, 3.4, 4.2, 17.8, 3.2, 0, 0, 0x1f4fa3, 0xffffff, 32, 6, -6, 144,
    [[0, -12, 0, 0, 0, 4.2, 4, 1, 7], [0, -12, 0, 0, 4.2, 17.8, 4, 1, 4]], 16, 0x1f4fa3, 0xffffff];
  const frame = [];
  F.details(podium, (kind, x, y, z, dx, dz, sx, sy, sz, colour) => kind === "slab" && colour?.getHex() === 0x1f4fa3 && frame.push({ sx, sy }));
  expect(frame.filter((m) => m.sy > 10).length).toBeGreaterThanOrEqual(4);
  expect(frame.filter((m) => m.sx > 11).length).toBe(5);
});

test("roofs vary: dishes, masts, gardens, pergolas, solar panels and billboards, all on the roof", () => {
  const seen = new Set();
  for (let id = 1; id < 400; id++) {
    const type = [0, 1, 2, 3][id % 4];
    const b = { id, type, height: 30, area: 400, roof: [0, 0], faces: [{ a: [-10, -10], b: [-10, 10], y0: 0, y1: 30 }] };
    let kinds = "";
    F.roof(b, (kind, x, y, z, dx, dz, sx, sy) => {
      expect(y).toBeGreaterThanOrEqual(30);
      expect(Math.hypot(x, z)).toBeLessThan(14);
      kinds += kind + (sy > 8 ? "-mast" : sy === 0.06 ? "-solar" : sy > 3 ? "-billboard" : "") + ",";
    }, F.roofRandom(id), 1, 0);
    for (const k of kinds.split(",")) if (k) seen.add(k);
  }
  for (const kind of ["dome", "tank-mast", "slab-solar", "slab-billboard", "grill"]) expect(seen).toContain(kind);
});

test("the led screens play original bilingual adverts and colour loops, a few frames a second", () => {
  const texts = [];
  const ctx = new Proxy(
    {},
    {
      get: (_, key) =>
        key === "fillText"
          ? (text) => texts.push(text)
          : key === "measureText"
            ? (text) => ({ width: text.length * 10 })
            : key === "createLinearGradient" || key === "createRadialGradient"
              ? () => ({ addColorStop() {} })
              : () => {},
      set: () => true,
    },
  );
  for (let k = 0; k < 8; k++) for (let t = 0; t < 60; t += 7) F.drawScreen(ctx, 256, 128, k, t);
  expect(texts.some((t) => /[\u0980-\u09ff]/.test(t))).toBe(true);
  expect(texts.some((t) => /^[A-Z0-9% ]+$/.test(t))).toBe(true);
  const screens = F.ledScreens();
  expect(screens.tick(1000)).toBe(true);
  expect(screens.tick(1050)).toBe(false); // the same frame at 5 a second.
  expect(screens.tick(1250)).toBe(true);
});

test("landmark led screens map onto the led canvas grid", async () => {
  const L = await import(deck.path("landmarks.js"));
  expect(L.LED_SCREENS.grid).toEqual([F.LED.cols, F.LED.rows]);
});
