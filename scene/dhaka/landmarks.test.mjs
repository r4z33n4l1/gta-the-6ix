import { afterAll, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// the deck is staged flat, so stage this module beside the shared three.js.
const root = join(import.meta.dir, "../..");
const stage = mkdtempSync(join(tmpdir(), "dhaka-landmarks-"));
copyFileSync(join(root, "deck/three.js"), join(stage, "three.js"));
copyFileSync(join(import.meta.dir, "deck/landmarks.js"), join(stage, "landmarks.js"));
for (const file of readdirSync(join(import.meta.dir, "deck")).filter((f) => /^landmarks.+\.js$/.test(f)))
  copyFileSync(join(import.meta.dir, "deck", file), join(stage, file));
const T = await import(join(stage, "three.js"));
const L = await import(join(stage, "landmarks.js"));
afterAll(() => rmSync(stage, { recursive: true, force: true }));

const byId = (id) => L.sites.find((s) => s.id === id);
const near = (a, b, metres) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= metres;

test("projection follows the regional origin: x south, z west", () => {
  expect(L.project(23.7806, 90.4168)).toEqual([0, 0]);
  const [x, z] = L.project(23.7706, 90.4068);
  expect(x).toBeCloseTo(1111, 0);
  expect(z).toBeCloseTo(1019, 0);
});

test("each landmark sits at its mapped place in dhaka", () => {
  // independent rough fixes for each site (well inside a city block).
  const expected = {
    parliament: [23.7625, 90.3785, 160],
    "shaheed-minar": [23.7272, 90.3966, 80],
    "bashundhara-city": [23.7509, 90.3906, 120],
  };
  for (const [id, [lat, lon, tolerance]] of Object.entries(expected)) {
    const site = byId(id);
    expect(site).toBeDefined();
    expect(near([site.x, site.z], L.project(lat, lon), tolerance)).toBe(true);
  }
  const bridges = L.sites.filter((s) => s.group === "Hatirjheel bridges");
  expect(bridges.length).toBeGreaterThanOrEqual(3);
  for (const bridge of bridges) {
    // hatirjheel lies between tejgaon, gulshan, rampura and moghbazar.
    const [x, z] = [bridge.x, bridge.z];
    expect(x).toBeGreaterThan(L.project(23.778, 0)[0]);
    expect(x).toBeLessThan(L.project(23.735, 0)[0]);
    expect(z).toBeGreaterThan(L.project(0, 90.428)[1]);
    expect(z).toBeLessThan(L.project(0, 90.395)[1]);
    expect(bridge.length).toBeGreaterThan(15);
  }
});

test("sites publish footprints that the regional buildings can avoid", () => {
  for (const site of L.sites) {
    expect(site.footprint.length).toBeGreaterThanOrEqual(3);
    expect(site.radius).toBeGreaterThan(5);
    expect(site.height).toBeGreaterThan(0);
    expect(site.view.from).toHaveLength(3);
    expect(L.landmarkAt(site.footprint[0][0], site.footprint[0][1], 0.5)?.id).toBeDefined();
  }
  const parliament = byId("parliament");
  expect(L.landmarkAt(parliament.x, parliament.z)?.id).toBe("parliament");
  expect(L.landmarkAt(parliament.x + parliament.radius + 50, parliament.z)).toBeNull();
  const city = byId("bashundhara-city");
  expect(L.landmarkAt(city.x, city.z)?.id).toBe("bashundhara-city");
  expect(L.landmarkAt(0, 0)).toBeNull();
});

test("real scale: the assembly, the minar and the mall stand at their heights", () => {
  const parliament = byId("parliament");
  expect(parliament.height).toBeGreaterThan(47);
  expect(parliament.height).toBeLessThan(60);
  // the mapped main building is 151 m east-west by 174 m north-south.
  const xs = parliament.building.map((p) => p[0]),
    zs = parliament.building.map((p) => p[1]);
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(174, -1);
  expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(151, -1);
  expect(parliament.water.length).toBe(2);
  expect(byId("shaheed-minar").height).toBeLessThan(20);
  const city = byId("bashundhara-city");
  expect(city.podium).toBeGreaterThan(20);
  expect(city.height).toBeGreaterThan(70);
  expect(city.osm).toContain(24448713);
});

test("perforated walls keep their apertures open and face outward", () => {
  const { circle, triangle, rect } = L.aperture;
  const wall = L.perforated(20, 20, 1, [circle(0, 12, 4, 16), triangle(-6, 2, 4, 5), rect(6, 2, 3, 6)]);
  const p = wall.attributes.position.array;
  const n = wall.attributes.normal.array;
  // the hole areas are not covered by any face triangle.
  const area = (ax, ay, bx, by, cx, cy) => Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  let front = 0;
  for (let i = 0; i < p.length; i += 9) {
    if (p[i + 2] === 0.5 && p[i + 5] === 0.5 && p[i + 8] === 0.5) {
      front += area(p[i], p[i + 1], p[i + 3], p[i + 4], p[i + 6], p[i + 7]);
      expect(n[i + 2]).toBeCloseTo(1);
    }
  }
  const holes = 16 * 0.5 * 4 * 4 * Math.sin((2 * Math.PI) / 16) + 10 + 18;
  expect(front).toBeCloseTo(400 - holes, 1);
});

test("prisms face outward whichever way the outline winds", () => {
  for (const outline of [
    [
      [0, 0],
      [10, 0],
      [10, 6],
      [0, 6],
    ],
    [
      [0, 0],
      [0, 6],
      [10, 6],
      [10, 0],
    ],
  ]) {
    const out = L.prism(outline, 0, 4);
    for (let i = 0; i < out.length; i += 9) {
      const a = new T.Vector3(out[i], out[i + 1], out[i + 2]);
      const b = new T.Vector3(out[i + 3], out[i + 4], out[i + 5]);
      const c = new T.Vector3(out[i + 6], out[i + 7], out[i + 8]);
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      const mid = a.add(b).add(c).divideScalar(3).sub(new T.Vector3(5, 2, 3));
      expect(normal.dot(mid)).toBeGreaterThan(0);
    }
  }
});

test("addLandmarks installs a few merged draws with lit night glazing", () => {
  const scene = new T.Scene();
  const landmarks = L.addLandmarks(scene);
  expect(scene.getObjectByName("dhaka-landmarks")).toBe(landmarks.group);
  // four shared draws, four for the parliament and its two-draw skyline copy.
  const meshes = landmarks.group.children.filter((m) => m.isMesh);
  expect(meshes.length).toBeLessThanOrEqual(8);
  const skyline = landmarks.group.getObjectByName("dhaka-icon-skyline");
  expect(skyline.children.length).toBe(2);
  let triangles = 0;
  for (const mesh of meshes) {
    const { position, normal, color } = mesh.geometry.attributes;
    expect(normal.count).toBe(position.count);
    if (mesh.material.vertexColors) expect(color.count).toBe(position.count);
    for (const v of position.array) expect(Number.isFinite(v)).toBe(true);
    triangles += position.count / 3;
  }
  expect(triangles).toBeGreaterThan(5000);
  expect(triangles).toBeLessThan(120000);

  // every mesh stays within the published footprints' bounds.
  const corners = L.sites.flatMap((s) => s.footprint).concat(L.sites.filter((s) => s.water).flatMap((s) => s.water.flat()));
  const box = { min: { x: Infinity, y: Infinity, z: Infinity }, max: { x: -Infinity, y: -Infinity, z: -Infinity } };
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox();
    for (const k of ["x", "y", "z"]) {
      box.min[k] = Math.min(box.min[k], mesh.geometry.boundingBox.min[k]);
      box.max[k] = Math.max(box.max[k], mesh.geometry.boundingBox.max[k]);
    }
  }
  expect(box.min.x).toBeGreaterThan(Math.min(...corners.map((p) => p[0])) - 2);
  expect(box.max.x).toBeLessThan(Math.max(...corners.map((p) => p[0])) + 2);
  expect(box.min.z).toBeGreaterThan(Math.min(...corners.map((p) => p[1])) - 2);
  expect(box.max.z).toBeLessThan(Math.max(...corners.map((p) => p[1])) + 2);
  expect(box.min.y).toBeGreaterThan(-1.5);
  expect(box.max.y).toBeLessThan(130);

  landmarks.update(1);
  const glass = meshes.find((m) => m.name.endsWith("glass")).material;
  expect(glass.emissiveIntensity).toBeGreaterThan(0.3);
  landmarks.update(0);
  expect(glass.emissiveIntensity).toBe(0);
  landmarks.dispose();
  expect(scene.children).toHaveLength(0);
});

test("models stay inside their published footprints", () => {
  const buckets = L.buildLandmarks();
  let outside = 0,
    total = 0;
  for (const set of [buckets, buckets.icon])
  for (const name of ["solid", "glass", "glow"])
    for (const g of set[name]) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        total++;
        if (!L.landmarkAt(p[i], p[i + 2], 1.5)) outside++;
      }
    }
  expect(total).toBeGreaterThan(10000);
  expect(outside).toBe(0);
});

test("the parliament is the icon: lit at night and kept on the far skyline", () => {
  const icon = byId(L.ICON);
  expect(icon.id).toBe("parliament");
  const buckets = L.buildLandmarks();
  // glow panels behind the shells and the lantern light it after dark.
  expect(buckets.icon.glow.length).toBeGreaterThan(20);
  expect(buckets.skyline.solid.length).toBeGreaterThan(20);
  // from gulshan 1 at street level the icon is beyond the 1.9 km far plane, so
  // a copy scaled about the eye stands in front of it, inside the far plane.
  const eye = { x: 0, y: 1.6, z: 0 };
  const pose = L.skylinePose(icon, eye, 1900);
  expect(pose.distance).toBeGreaterThan(4000);
  expect(pose.distance * pose.scale + icon.radius * pose.scale).toBeLessThan(1900);
  // in flight the far plane reaches it and the real model draws instead.
  expect(L.skylinePose(icon, eye, 96000)).toBeNull();
  expect(L.skylinePose(icon, { x: icon.x + 300, y: 2, z: icon.z }, 1900)).toBeNull();

  const scene = new T.Scene();
  const landmarks = L.addLandmarks(scene);
  const glow = landmarks.group.getObjectByName("dhaka-icon-glow");
  landmarks.update(1);
  expect(glow.material.color.r).toBeCloseTo(1);
  landmarks.update(0);
  expect(glow.material.color.r).toBeCloseTo(0.3);
  // the copy collapses when the camera can already see the real model.
  const copy = landmarks.group.getObjectByName("dhaka-icon-skyline-solid");
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 96000);
  camera.updateMatrixWorld();
  copy.onBeforeRender(null, scene, camera);
  expect(copy.matrixWorld.elements[0]).toBe(0);
  camera.far = 1900;
  copy.onBeforeRender(null, scene, camera);
  expect(copy.matrixWorld.elements[0]).toBeGreaterThan(0.2);
  expect(copy.matrixWorld.elements[0]).toBeLessThan(0.5);
  landmarks.dispose();
});
