import { afterAll, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// the deck is staged flat, so stage the landmarks beside the shared three.js.
const root = join(import.meta.dir, "../..");
const stage = mkdtempSync(join(tmpdir(), "dhaka-landmarks-city-"));
copyFileSync(join(root, "deck/three.js"), join(stage, "three.js"));
for (const file of readdirSync(join(import.meta.dir, "deck")).filter((f) => /^landmarks.*\.js$/.test(f)))
  copyFileSync(join(import.meta.dir, "deck", file), join(stage, file));
const L = await import(join(stage, "landmarks.js"));
afterAll(() => rmSync(stage, { recursive: true, force: true }));

const city = L.sites.filter((s) => s.module === "city");
const byId = (id) => city.find((s) => s.id === id);

// independent rough fixes for each building (latitude, longitude, metres),
// and the height range its measured outline allows.
const expected = {
  "novo-theatre": { at: [23.7637, 90.3873, 80], osm: 737591047, height: [18, 28] },
  sonargaon: { at: [23.7495, 90.3945, 80], osm: 32562242, height: [16, 26] },
  intercontinental: { at: [23.7411, 90.397, 80], osm: 741140903, height: [28, 40] },
  "jamuna-future-park": { at: [23.8133, 90.4239, 150], osm: 586535435, height: [28, 40] },
  "airport-t3": { at: [23.843, 90.411, 300], osm: 1172183216, height: [28, 40] },
  "hatirjheel-amphitheatre": { at: [23.7711, 90.4134, 60], osm: 1065574904, height: [3, 9] },
};

// which city site each vertex of the shared buckets belongs to; bridges are
// listed first, so a vertex over a footbridge's footprint is the bridge's.
const buckets = L.buildLandmarks();
const owned = [];
for (const name of ["solid", "glass", "glow", "water"])
  for (const g of buckets[name]) {
    const p = g.attributes.position.array;
    const owners = new Map();
    for (let i = 0; i < p.length; i += 3) {
      const site = L.landmarkAt(p[i], p[i + 2], 1.5);
      if (site?.module === "city") owners.set(site.id, (owners.get(site.id) || 0) + 1);
    }
    const [id, count] = [...owners].sort((a, b) => b[1] - a[1])[0] || [];
    if (id && count * 2 > p.length / 3) owned.push({ id, name, p });
  }

test("the six city landmarks publish complete site records", () => {
  expect(city.map((s) => s.id).sort()).toEqual(Object.keys(expected).sort());
  for (const s of city) {
    expect(typeof s.name).toBe("string");
    expect(s.osm).toContain(expected[s.id].osm);
    for (const v of [s.x, s.z, s.heading, s.height, s.radius, s.latitude, s.longitude, ...s.view.from, ...s.view.at]) expect(Number.isFinite(v)).toBe(true);
    expect(s.footprint.length).toBeGreaterThanOrEqual(3);
    expect(L.landmarkAt(s.x, s.z)?.id).toBe(s.id);
  }
});

test("each sits at its mapped place in dhaka", () => {
  for (const [id, { at }] of Object.entries(expected)) {
    const s = byId(id);
    const [x, z] = L.project(at[0], at[1]);
    expect(Math.hypot(s.x - x, s.z - z)).toBeLessThan(at[2]);
    // the published latitude and longitude agree with the world position.
    const [u, v] = L.project(s.latitude, s.longitude);
    expect(Math.hypot(s.x - u, s.z - v)).toBeLessThan(1);
  }
});

test("heights are realistic, and the published height is the model's top", () => {
  const top = {};
  for (const { id, p } of owned) for (let i = 1; i < p.length; i += 3) top[id] = Math.max(top[id] ?? 0, p[i]);
  for (const [id, { height }] of Object.entries(expected)) {
    const s = byId(id);
    expect(s.height).toBeGreaterThanOrEqual(height[0]);
    expect(s.height).toBeLessThanOrEqual(height[1]);
    expect(top[id]).toBeLessThanOrEqual(s.height + 0.5);
    expect(top[id]).toBeGreaterThan(s.height - 2);
  }
});

test("footprints hold the models without swallowing their neighbourhoods", () => {
  // generous ceilings on each footprint's area in square metres.
  const ceiling = {
    "novo-theatre": 12000,
    sonargaon: 15000,
    intercontinental: 8000,
    "jamuna-future-park": 70000,
    "airport-t3": 175000, // the mapped outline alone is 136,000
    "hatirjheel-amphitheatre": 5000,
  };
  for (const s of city) expect(Math.abs(L.signedArea(s.footprint))).toBeLessThan(ceiling[s.id]);
  // the intercontinental's outline is its grounds; the hotel stands inside them.
  const hotel = byId("intercontinental");
  const within = (ring, x, z) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      if (ring[i][1] > z !== ring[j][1] > z && x < ((ring[j][0] - ring[i][0]) * (z - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit;
    return hit;
  };
  expect(within(hotel.grounds, hotel.x, hotel.z)).toBe(true);
  expect(Math.abs(L.signedArea(hotel.footprint))).toBeLessThan(Math.abs(L.signedArea(hotel.grounds)) * 0.5);
  let outside = 0,
    total = 0;
  for (const name of ["solid", "glass", "glow", "water"])
    for (const g of buckets[name]) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        total++;
        expect(Number.isFinite(p[i]) && Number.isFinite(p[i + 1]) && Number.isFinite(p[i + 2])).toBe(true);
        if (!L.landmarkAt(p[i], p[i + 2], 1.5)) outside++;
      }
    }
  expect(total).toBeGreaterThan(10000);
  expect(outside).toBe(0);
  // and each city model's own vertices lie inside its own footprint.
  for (const { id, p } of owned)
    for (let i = 0; i < p.length; i += 3) {
      const site = L.landmarkAt(p[i], p[i + 2], 1.5);
      if (site?.city) expect(site.id).toBe(id);
    }
});

test("the six stay within the triangle budget", () => {
  const triangles = {};
  for (const { id, p } of owned) triangles[id] = (triangles[id] || 0) + p.length / 9;
  for (const id of Object.keys(expected)) expect(triangles[id]).toBeGreaterThan(150);
  const total = Object.values(triangles).reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThan(3000);
  expect(total).toBeLessThan(25000);
  // glass and glow both appear, so the buildings light up at night.
  expect(owned.some((o) => o.name === "glass")).toBe(true);
  expect(owned.some((o) => o.name === "glow")).toBe(true);
});
