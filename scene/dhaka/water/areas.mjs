// collect every body of water the dhaka game simulates into one dataset:
// scene/dhaka/deck/water-areas.js for the deck and scene/dhaka/water-data.rs
// (staged as logic/src/water_data.rs) for the simulation. both come from the
// same rounded numbers, so deck/water-physics.js and logic/src/water.rs agree.
//
//   bun scene/dhaka/water/areas.mjs [path/to/district.json]
//
// sources, all © OpenStreetMap contributors (ODbL 1.0):
//   - the detail core's lakes and park ponds: a dhaka build's deck/district.json
//     "water" (scene/district.py: the survey's water minus the roadway), by
//     default $DHAKA_OUTPUT/deck/district.json;
//   - hatirjheel, gulshan-badda lake and the buriganga: deck/water-routes.js
//     (water/collect.py), clipped to 300 m around the boat routes;
//   - bridges: regional roads (region/world.json.gz) and district roads that
//     cross that water; jetties: the boat network's berths and landings.
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { jetties, water as routeWater } from "../deck/water-routes.js";
import { WATER } from "../deck/water-service.js";
import { BRIDGE, JETTY, KINDS, SWIM, makeWater } from "../deck/water-physics.js";
import { rustData } from "./rust.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const DHAKA = join(HERE, "..");
const districtPath =
  process.argv[2] ||
  join(process.env.DHAKA_OUTPUT || join(DHAKA, "../../target/cache/build/dhaka-drive"), "deck/district.json");
const district = JSON.parse(await readFile(districtPath, "utf8"));
const world = JSON.parse(gunzipSync(await readFile(join(DHAKA, "region/world.json.gz"))).toString());

// the detailed core draws its lakes at this level (scene/editions/layout.py),
// the regional boat water at WATER (deck/boats.js). where both cover a spot,
// the higher one is the one you see.
const CORE_SURFACE = -0.85;
// deepest water per kind, metres: the lakes are shallow, the river is not.
const DEPTH = { lake: 3, pond: 2, river: 6 };
// the buriganga runs east-south-east past sadarghat (x south, z west).
const RIVER_FLOW = [0.16, -0.32];
const POND_AREA = 15000;

const r1 = (v) => Math.round(v * 10) / 10;
const ringArea = (r) => {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, z1] = r[i],
      [x2, z2] = r[(i + 1) % r.length];
    a += x1 * z2 - x2 * z1;
  }
  return Math.abs(a / 2);
};

// douglas-peucker on an open run of points.
function simplify(points, tolerance) {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = points[a],
      [bx, bz] = points[b];
    const ex = bx - ax,
      ez = bz - az,
      l = Math.hypot(ex, ez) || 1e-9;
    let best = -1,
      far = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((points[i][0] - ax) * ez - (points[i][1] - az) * ex) / l;
      if (d > far) {
        far = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function ring(points, tolerance) {
  const open = points.length > 1 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1] ? points.slice(0, -1) : points;
  // split the closed ring at its far point so both halves simplify cleanly.
  let far = 0,
    d = 0;
  for (let i = 1; i < open.length; i++) {
    const e = Math.hypot(open[i][0] - open[0][0], open[i][1] - open[0][1]);
    if (e > d) [d, far] = [e, i];
  }
  const a = simplify(open.slice(0, far + 1), tolerance);
  const b = simplify([...open.slice(far), open[0]], tolerance);
  const out = [...a, ...b.slice(1, -1)].map(([x, z]) => [r1(x), r1(z)]);
  return out.length >= 3 ? out : null;
}

const parks = district.parks ?? [];
const inRing = (r, x, z) => {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j],
      [bx, bz] = r[i];
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) hit = !hit;
  }
  return hit;
};
// share of a ring's area that lies in a mapped park, by sampling.
function parkShare(r) {
  const xs = r.map((p) => p[0]),
    zs = r.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const step = Math.max(2, Math.sqrt(((x1 - x0) * (z1 - z0)) / 400));
  let n = 0,
    inPark = 0;
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let z = z0 + step / 2; z < z1; z += step) {
      if (!inRing(r, x, z)) continue;
      n++;
      if (parks.some((p) => inRing(p, x, z))) inPark++;
    }
  return n ? inPark / n : 0;
}

const LAKE_PARK = [-2260.2, 712.7];
const areas = [];
function add(id, name, kind, surface, rings, flow = [0, 0]) {
  const outer = rings[0];
  const xs = [],
    zs = [];
  for (const [x, z] of outer) xs.push(x), zs.push(z);
  areas.push({
    id,
    name,
    kind,
    surface,
    depth: DEPTH[kind],
    flow,
    box: [Math.floor(Math.min(...xs)), Math.floor(Math.min(...zs)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...zs))],
    rings: rings.map((r) => r.flat()),
  });
}

for (const w of routeWater) {
  const kind = /buriganga|turag|river/i.test(w.name) ? "river" : "lake";
  w.polygons.forEach((polygon, i) => {
    const rings = polygon.map((r) => ring(r, 0.8)).filter(Boolean);
    if (!rings.length || ringArea(rings[0]) < 25) return;
    const slug = w.name.toLowerCase().replace(/[^a-z]+/g, "-");
    add(slug + (polygon.length > 1 || w.polygons.length > 1 ? "-" + i : ""), w.name, kind, WATER, rings, kind === "river" ? RIVER_FLOW : [0, 0]);
  });
}
district.water.forEach((points, i) => {
  const r = ring(points, 0.4);
  if (!r || ringArea(r) < 25) return;
  const size = ringArea(r);
  const xs = r.map((p) => p[0]),
    zs = r.map((p) => p[1]);
  const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  const pond = size < POND_AREA && parkShare(r) >= 0.6;
  const lakePark = Math.hypot(centre[0] - LAKE_PARK[0], centre[1] - LAKE_PARK[1]) < 320;
  const name = lakePark ? "Gulshan Lake Park" : pond ? "Park pond" : "Gulshan–Banani lakes";
  add("core-" + i, name, pond ? "pond" : "lake", CORE_SURFACE, [r]);
});

// bridges: any road segment with a sample over the mapped water. a road at
// grade over the lake is a bridge for this purpose; raised hatirjheel decks too.
const query = makeWater(areas, []);
const roads = [
  ...world.roads.map(([, width, , , flat]) => {
    const points = [];
    for (let i = 0; i < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
    return { width, points };
  }),
  ...district.roads,
];
const decks = [];
const seen = new Set();
for (const { width, points } of roads) {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.05) continue;
    let wet = false;
    for (let s = 0; s <= l && !wet; s += 2) wet = query(ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l).wet;
    if (!wet) continue;
    const deck = [r1(ax), r1(az), r1(bx), r1(bz), r1(width / 2 + 1.8), BRIDGE];
    const key = deck.join();
    if (seen.has(key)) continue;
    seen.add(key);
    decks.push(deck);
  }
}
// the hatirjheel footbridges (landmarks.js draws them; it needs three.js beside it).
const stage = await mkdtemp(join(tmpdir(), "dhaka-water-"));
await copyFile(join(DHAKA, "../../deck/three.js"), join(stage, "three.js"));
for (const name of ["landmarks.js", "landmarks-city.js"]) await copyFile(join(DHAKA, "deck", name), join(stage, name));
const { sites: landmarks } = await import(join(stage, "landmarks.js"));
await rm(stage, { recursive: true, force: true });
for (const site of landmarks.filter((s) => s.group === "Hatirjheel bridges" && s.kind === "foot"))
  for (let i = 1; i < site.line.length; i++) {
    const [ax, az] = site.line[i - 1],
      [bx, bz] = site.line[i];
    decks.push([r1(ax), r1(az), r1(bx), r1(bz), r1(site.width / 2 + 0.4), BRIDGE]);
  }
const bridges = decks.length;
// jetties: the pontoon at the berth and the gangway up to the landing.
for (const j of jetties) {
  const [bx, bz] = j.berth,
    [lx, lz] = j.landing;
  const l = Math.hypot(lx - bx, lz - bz) || 1;
  decks.push([r1(bx + ((lx - bx) / l) * 1.2), r1(bz + ((lz - bz) / l) * 1.2), r1(lx), r1(lz), 2.2, JETTY]);
}

const full = makeWater(areas, decks);

// where the tests and the browser check drive into the lake: a clear spot on
// a district street, facing open water near the gulshan lake jetty.
const buildings = district.buildings;
const obstacles = district.obstacles;
const blocked = (x, z, radius) =>
  obstacles.some(([ox, oz, r]) => Math.hypot(x - ox, z - oz) < r + radius) ||
  buildings.some((b) => {
    const xs = b.map((p) => p[0]),
      zs = b.map((p) => p[1]);
    if (x < Math.min(...xs) - radius || x > Math.max(...xs) + radius || z < Math.min(...zs) - radius || z > Math.max(...zs) + radius)
      return false;
    if (inRing(b, x, z)) return true;
    for (let i = 0, j = b.length - 1; i < b.length; j = i++) {
      const [ax, az] = b[j],
        [cx, cz] = b[i];
      const ex = cx - ax,
        ez = cz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      if (Math.hypot(x - ax - ex * t, z - az - ez * t) < radius) return true;
    }
    return false;
  });
const berth = jetties.find((j) => j.id === "gulshan-lake").berth;
let probe = null;
for (const { width, points } of district.roads) {
  if (width < 5) continue;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i];
    const l = Math.hypot(bx - ax, bz - az);
    for (let s = 3; s < l - 3; s += 2) {
      const x = ax + ((bx - ax) * s) / l,
        z = az + ((bz - az) * s) / l;
      const far = Math.hypot(x - berth[0], z - berth[1]);
      if (far > 110 || (probe && far >= probe.far) || full(x, z).wet) continue;
      // the nearest deep water, straight ahead.
      for (let k = 0; k < 72; k++) {
        const h = (k / 72) * 2 * Math.PI;
        const fx = Math.sin(h),
          fz = -Math.cos(h);
        let edge = null;
        for (let t = 1; t < 16; t += 0.5) {
          if (full(x + fx * t, z + fz * t).wet) {
            edge = t;
            break;
          }
        }
        if (edge === null) continue;
        const end = full(x + fx * (edge + 7), z + fz * (edge + 7));
        if (!end.wet || end.deck || end.depth < 2) continue;
        let clear = true;
        for (let t = -2.4; t <= edge + 7 && clear; t += 0.5) clear = !blocked(x + fx * t, z + fz * t, 1.05);
        if (!clear) continue;
        probe = { far, at: [r1(x), r1(z), Math.round(h * 1e4) / 1e4] };
        break;
      }
    }
  }
}
if (!probe) throw Error("no clear street faces the gulshan lake");

// where npc swimmers gather in the daytime: the deep water nearest each anchor.
function deepNear([ax, az], reach) {
  let best = null;
  for (let x = ax - reach; x <= ax + reach; x += 3)
    for (let z = az - reach; z <= az + reach; z += 3) {
      const w = full(x, z);
      if (!w.wet || w.deck || w.depth < Math.min(2, w.kind === "pond" ? 1.9 : 2)) continue;
      const d = Math.hypot(x - ax, z - az);
      if (!best || d < best.d) best = { d, x: r1(x), z: r1(z) };
    }
  return best;
}
const sites = [];
for (const [id, name, anchor, radius, count] of [
  ["gulshan-lake-park", "Gulshan Lake Park", LAKE_PARK, 30, 4],
  ["hatirjheel", "Hatirjheel", [1892.7, 828.8], 45, 3],
  ["gulshan-lake", "Gulshan Lake", [80, -330], 28, 3],
]) {
  const at = deepNear(anchor, 420);
  if (!at) throw Error("no swimming water near " + id);
  sites.push({ id, name, x: at.x, z: at.z, radius, count });
}

const head = `// generated by scene/dhaka/water/areas.mjs. do not edit.
// © OpenStreetMap contributors, Open Database License 1.0: the detail core's
// lakes and ponds (district.json) and the boat water (water-routes.js).
// local metres, x south and z west of gulshan 1. rings are flat [x, z, ...].
`;
const js =
  head +
  "export const AREAS = " + JSON.stringify(areas) + ";\n" +
  "// [x1, z1, x2, z2, half width, 1 bridge | 2 jetty]\n" +
  "export const DECKS = " + JSON.stringify(decks) + ";\n" +
  "// where npc swimmers gather in the daytime.\n" +
  "export const SITES = " + JSON.stringify(sites) + ";\n" +
  "// a clear street spot facing the gulshan lake: x, z, heading (forward is (sin h, -cos h)).\n" +
  "export const PROBE = " + JSON.stringify(probe.at) + ";\n";
await writeFile(join(DHAKA, "deck/water-areas.js"), js.replaceAll("],[", "],\n["));
await writeFile(join(DHAKA, "water-data.rs"), rustData({ areas, decks, probe: probe.at }));
// fixed points both halves check themselves against (water-physics.test.mjs
// and water-tests.rs): x, z, wet, depth, surface, kind index, deck.
let seed = 20261214;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const rows = [];
for (const a of areas) {
  const [x0, z0, x1, z1] = a.box;
  for (let k = 0; k < 6; k++) {
    const x = r1(x0 + (x1 - x0) * random()),
      z = r1(z0 + (z1 - z0) * random());
    const w = full(x, z);
    rows.push([x, z, w.wet ? 1 : 0, w.depth.toFixed(4), w.wet ? w.surface : 0, w.wet ? KINDS.indexOf(w.kind) : 255, w.deck].join(","));
  }
}
for (const [x1, z1, x2, z2] of decks.slice(0, 40)) rows.push([r1((x1 + x2) / 2), r1((z1 + z2) / 2)].map(String).concat((() => {
  const w = full(r1((x1 + x2) / 2), r1((z1 + z2) / 2));
  return [w.wet ? 1 : 0, w.depth.toFixed(4), w.wet ? w.surface : 0, w.wet ? KINDS.indexOf(w.kind) : 255, w.deck];
})()).join(","));
await writeFile(join(HERE, "parity.csv"), "x,z,wet,depth,surface,kind,deck\n" + rows.join("\n") + "\n");
const vertices = areas.reduce((n, a) => n + a.rings.reduce((m, r) => m + r.length / 2, 0), 0);
console.log(
  `${areas.length} areas (${areas.filter((a) => a.kind === "pond").length} ponds), ${vertices} vertices, ` +
    `${bridges} bridge segments, ${decks.length - bridges} jetties, probe ${probe.at}, ` +
    sites.map((s) => `${s.id} ${s.x},${s.z}`).join("; ") + `, swim from ${SWIM} m`,
);
