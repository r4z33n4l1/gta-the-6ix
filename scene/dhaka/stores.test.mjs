import { afterAll, expect, test } from "bun:test";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck, testPlace } from "./stage-deck.mjs";

// stores.json: real business and building names placed on the district's walls.
const here = import.meta.dir;
const data = JSON.parse(readFileSync(join(here, "deck/stores.json"), "utf8"));
const survey = JSON.parse(readFileSync(join(here, "dhaka.json"), "utf8"));
const stage = stageDeck("stores", testPlace());
afterAll(() => stage.dispose());
// signs.js lives beside location.js and is staged into deck/ by the build.
copyFileSync(join(here, "signs.js"), stage.path("signs.js"));
const art = await import(stage.path("stores-art.js"));
const stores = await import(stage.path("stores.js"));

const BENGALI = /[ঀ-৿]/;
const LATIN = /^[\x00-ɏ‘-”–—]+$/;

test("stores.json credits its sources and stays small", () => {
  expect(data.attribution).toContain("© OpenStreetMap contributors");
  expect(data.attribution).toContain("Overture Maps");
  expect(readFileSync(join(here, "deck/stores.json")).length).toBeLessThan(800_000);
  expect(data.styles).toEqual(art.styleNames);
});

test("thousands of real names, english and bangla in their own scripts", () => {
  expect(data.signs.length).toBeGreaterThan(5000);
  expect(data.names.length).toBeGreaterThan(4000);
  let both = 0;
  for (const [en, bn] of data.names) {
    expect(en || bn).toBeTruthy();
    if (en) expect(en).toMatch(LATIN);
    if (bn) expect(bn).toMatch(BENGALI);
    if (en && bn) both++;
    expect((en ?? "").length).toBeLessThanOrEqual(46);
    // an address is not a name.
    expect(en ?? "").not.toMatch(/^\d+\s*#?\s*house$/i);
  }
  expect(both).toBeGreaterThan(200);
  const all = new Set(data.names.map((n) => n[0]));
  for (const known of ["Navana Tower", "Police Plaza Concord", "Gulshan Shopping Center"]) {
    const found = [...all].some((n) => n?.toLowerCase().includes(known.toLowerCase().split(" ")[0]));
    expect(found).toBe(true);
  }
});

test("stores.json names its columns", () => {
  expect(data.columns).toEqual(["x", "z", "y", "yaw", "width", "height", "roof", "style", "name"]);
});

// stores/ids.json is the collector's sidecar: per sign row, [source id, building key].
const ids = JSON.parse(readFileSync(join(here, "stores/ids.json"), "utf8"));

test("one real business stands on one building only", () => {
  expect(ids.length).toBe(data.signs.length);
  const buildings = new Map();
  for (const [source, building] of ids) {
    // osm, overture, or a landmark model's own name.
    expect(source).toMatch(/^([nwr]\d+|o:[0-9a-f-]+|l:[a-z-]+)$/);
    if (!buildings.has(source)) buildings.set(source, new Set());
    buildings.get(source).add(building);
  }
  const spread = [...buildings].filter(([, set]) => set.size > 1).map(([source]) => source);
  expect(spread).toEqual([]);
  // a business may show on more than one face of its own building, never across town.
  const rows = new Map();
  ids.forEach(([source], i) => rows.set(source, [...(rows.get(source) ?? []), data.signs[i]]));
  for (const [source, signs] of rows)
    for (const s of signs) expect(Math.hypot(s[0] - signs[0][0], s[1] - signs[0][1]), source).toBeLessThan(250);
});

test("the same name far apart is a chain with separate mapped branches", () => {
  const sources = new Map();
  ids.forEach(([source], i) => {
    const name = data.signs[i][8];
    if (!sources.has(name)) sources.set(name, new Set());
    sources.get(name).add(source);
  });
  for (const [name, set] of sources) {
    const count = data.signs.filter((s, i) => s[8] === name && !s[6]).length;
    // each fascia with this name comes from a mapped business; none is repeated to fill walls.
    expect(count, data.names[name].join(" / ")).toBeLessThanOrEqual(set.size);
  }
  // osm spellings pass through unchanged, typos included.
  expect(data.names.some(([en]) => en === "MS Phramacy")).toBe(true);
});

// axes: dhaka.json is survey [south, east]; the game and stores.json are [south, west],
// so survey [s, e] is game [s, -e]. five landmarks pin the signs to the right side.
test("known businesses sit on their own surveyed building, not its mirror image", () => {
  const pins = [
    // [source id, survey building id or null, survey point of the osm feature]
    ["w376986087", 376986087, [-1404, -227]], // Westin Hotel Dhaka
    ["w345170898", 345170898, null], // Gulshan Central Masjid (Azad Masjid)
    ["w99408496", 99408496, null], // Navana Tower Shopping Complex
    ["n2403845158", null, [-1716.8, -182.3]], // Unimart, Gulshan 2
    ["n9523877468", null, [-1478.7, -235.3]], // Bata, Gulshan Avenue
  ];
  for (const [source, building, point] of pins) {
    const rows = data.signs.filter((_, i) => ids[i][0] === source);
    expect(rows.length, source).toBeGreaterThan(0);
    for (const [x, z] of rows) {
      const [s, e] = [x, -z];
      if (building) {
        const b = survey.buildings.find((b) => b.id === building);
        const xs = b.points.map((p) => p[0]),
          ys = b.points.map((p) => p[1]);
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        expect(wallDistance(x, z, [{ points: b.points, box }]), source).toBeLessThan(3);
      }
      if (point) expect(Math.hypot(s - point[0], e - point[1]), source).toBeLessThan(25);
    }
  }
});

test("landmark models and gap-fill towers carry their names on the roof", () => {
  const roofOf = (source) => data.signs.filter((s, i) => ids[i][0] === source && s[6]);
  // police plaza is a model, not a survey building: one name, at the model's height.
  const plaza = roofOf("l:police-plaza");
  expect(plaza.length).toBe(1);
  expect(plaza[0][2]).toBeGreaterThan(80);
  // the banani sheraton is missing from osm; it names an open buildings tower.
  const sheraton = data.signs.filter((s, i) => s[6] && data.names[s[8]][0] === "Sheraton" && ids[i][1].startsWith("d9"));
  expect(sheraton.length).toBe(1);
  expect(sheraton[0][2]).toBeGreaterThan(60);
  expect(Math.hypot(sheraton[0][0] + 1475, sheraton[0][1] - 1237)).toBeLessThan(120);
});

test("rooftop names sit on the surveyed roofs", () => {
  const heights = new Map(survey.buildings.map((b) => [b.id, b.height]));
  let checked = 0;
  data.signs.forEach((s, i) => {
    const key = ids[i][1];
    if (!s[6] || !key.startsWith("d")) return;
    const height = heights.get(Number(key.slice(1)));
    if (height == null) return;
    expect(Math.abs(s[2] - 0.25 - height), key).toBeLessThan(0.2);
    checked++;
  });
  expect(checked).toBeGreaterThan(150);
});

test("a complex mapped as several footprints shows its name once", () => {
  const bulu = data.names.findIndex(([en]) => en === "Bulu Ocean Tower");
  expect(data.signs.filter((s) => s[8] === bulu).length).toBe(1);
});

test("a trade word alone is a category, never a business name", () => {
  for (const generic of ["Saloon", "Tailor Shop", "Electronics Shop", "Bakery Shop", "Pharmacy", "Police Box"])
    expect(data.names.some(([en]) => en?.toLowerCase() === generic.toLowerCase()), generic).toBe(false);
  // one named building, even when the name is mapped on buildings 300 m apart.
  const concord = data.names.findIndex(([en]) => en === "Concord White House");
  expect(data.signs.filter((s) => s[8] === concord).length).toBeLessThanOrEqual(1);
});

// a guard, not a detector: shop signs hang on walls that run along their street.
// corners legitimately face a cross street, so a few percent look "across"; the
// collector's own rule (a wall's street must run along it) is what drops end walls.
test("nearly all district fascias run along the street they face", () => {
  const segments = [];
  for (const road of survey.roads)
    for (let i = 1; i < road.points.length; i++) {
      // survey [s, e] is game [s, -e].
      const [ax, ay] = road.points[i - 1],
        [bx, by] = road.points[i];
      segments.push([ax, -ay, bx, -by]);
    }
  const grid = new Map();
  const cell = (x, z) => `${Math.floor(x / 50)},${Math.floor(z / 50)}`;
  for (const g of segments) {
    const n = Math.max(1, Math.ceil(Math.hypot(g[2] - g[0], g[3] - g[1]) / 25));
    for (let k = 0; k <= n; k++) {
      const key = cell(g[0] + ((g[2] - g[0]) * k) / n, g[1] + ((g[3] - g[1]) * k) / n);
      if (!grid.has(key)) grid.set(key, new Set());
      grid.get(key).add(g);
    }
  }
  const [n, e, s, w] = survey.bounds;
  const fascias = data.signs.filter((r) => !r[6] && r[0] > n && r[0] < s && -r[1] > e && -r[1] < w && r[2] < 3);
  let checked = 0,
    across = 0;
  for (const [x, z, , yaw] of fascias.filter((_, i) => i % 5 === 0)) {
    const nx = Math.sin(yaw),
      nz = Math.cos(yaw);
    // the nearest road the sign looks at, within 30 m in front of it.
    let best = null,
      gap = Infinity;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const g of grid.get(`${Math.floor(x / 50) + i},${Math.floor(z / 50) + j}`) ?? []) {
          const dx = g[2] - g[0],
            dz = g[3] - g[1];
          const t = Math.max(0, Math.min(1, ((x - g[0]) * dx + (z - g[1]) * dz) / (dx * dx + dz * dz || 1)));
          const px = g[0] + t * dx - x,
            pz = g[1] + t * dz - z;
          const d = Math.hypot(px, pz);
          if (d < gap && px * nx + pz * nz > 0) [best, gap] = [g, d];
        }
    if (!best || gap > 30) continue;
    checked++;
    const dx = best[2] - best[0],
      dz = best[3] - best[1];
    // the sign's own axis (nz, -nx) against the road's direction.
    if (Math.abs((nz * dx - nx * dz) / Math.hypot(dx, dz)) < 0.5) across++;
  }
  expect(checked).toBeGreaterThan(300);
  expect(across / checked).toBeLessThan(0.05);
});

test("every sign has a sane size, height and facing", () => {
  const roofs = data.signs.filter((s) => s[6]);
  expect(roofs.length).toBeGreaterThan(100);
  for (const [x, z, y, yaw, w, h, roof, style, name] of data.signs) {
    expect(Number.isFinite(x + z + y + yaw)).toBe(true);
    expect(x).toBeGreaterThan(-3200);
    expect(x).toBeLessThan(5300);
    expect(Math.abs(yaw)).toBeLessThanOrEqual(Math.PI + 0.01);
    expect(style).toBeLessThan(data.styles.length);
    expect(name).toBeLessThan(data.names.length);
    if (roof) {
      expect(w).toBeLessThanOrEqual(42);
      expect(y).toBeGreaterThan(10);
    } else {
      expect(w).toBeGreaterThanOrEqual(1.9);
      // a fascia is a shopfront wide, not a wall: 6.5 m, 8.5 m for a mall, at most 1 m high.
      expect(w).toBeLessThanOrEqual(8.5);
      expect(h).toBeLessThanOrEqual(1.0);
      expect(h).toBeGreaterThanOrEqual(0.7);
      expect(y).toBeGreaterThanOrEqual(2.6);
      expect(y).toBeLessThan(25);
    }
  }
});

// survey points are [south, east]; the game is [south, west].
function wallDistance(x, z, buildings) {
  const s = x,
    e = -z;
  let best = Infinity;
  for (const b of buildings) {
    const [x0, y0, x1, y1] = b.box;
    if (s < x0 - 3 || s > x1 + 3 || e < y0 - 3 || e > y1 + 3) continue;
    const p = b.points;
    // inside the mapped outline counts as on it: the game cuts road clearance from
    // the frontage, so the drawn wall can sit behind the mapped one.
    let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++)
      if (p[i][1] > e !== p[j][1] > e && s < ((p[j][0] - p[i][0]) * (e - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    if (inside) return 0;
    for (let i = 0; i < p.length; i++) {
      const [ax, ay] = p[i],
        [bx, by] = p[(i + 1) % p.length];
      const dx = bx - ax,
        dy = by - ay;
      const t = Math.max(0, Math.min(1, ((s - ax) * dx + (e - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(s - ax - t * dx, e - ay - t * dy));
    }
  }
  return best;
}

test("district fascias sit on a mapped building wall, facing out", () => {
  const [n, e, s, w] = survey.bounds;
  const buildings = survey.buildings.map((b) => {
    const xs = b.points.map((p) => p[0]),
      ys = b.points.map((p) => p[1]);
    return { points: b.points, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  const district = data.signs.filter((r) => !r[6] && r[0] > n && r[0] < s && -r[1] > e && -r[1] < w);
  expect(district.length).toBeGreaterThan(1500);
  // a fixed sample keeps the check fast and the same on every run.
  const sample = district.filter((_, i) => i % 23 === 0);
  let near = 0;
  for (const [x, z] of sample) if (wallDistance(x, z, buildings) < 2.2) near++;
  expect(near / sample.length).toBeGreaterThan(0.95);
});

test("signs on one wall never overlap", () => {
  const byWall = new Map();
  for (const r of data.signs.filter((r) => !r[6])) {
    const key = `${Math.round(r[3] * 10)}:${r[2]}`;
    if (!byWall.has(key)) byWall.set(key, []);
    byWall.get(key).push(r);
  }
  let overlaps = 0;
  for (const group of byWall.values()) {
    group.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < Math.min(group.length, i + 6); j++) {
        const [a, b] = [group[i], group[j]];
        // only signs in the same plane can overlap: across the wall, not just near it.
        const nx = Math.sin(a[3]),
          nz = Math.cos(a[3]);
        const across = Math.abs((b[0] - a[0]) * nx + (b[1] - a[1]) * nz);
        const along = Math.abs((b[0] - a[0]) * nz - (b[1] - a[1]) * nx);
        if (across < 0.3 && along < (a[4] + b[4]) / 2 - 0.15) overlaps++;
      }
  }
  expect(overlaps).toBe(0);
});

test("addStores builds its meshes from the deck's three.js bundle", async () => {
  const T = await import(stage.path("three.js"));
  const scene = new T.Scene();
  const group = stores.addStores(scene);
  expect(scene.children).toContain(group);
  const meshes = group.children;
  expect(meshes.map((m) => m.name)).toEqual(["dhaka-stores-fascia", "dhaka-stores-roof"]);
  for (const mesh of meshes) {
    expect(mesh.material.name).toBe("shopfront");
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.geometry.index.count % 6).toBe(0);
  }
});

test("lookups find the names around a point", () => {
  expect(stores.storeAt(0, 0)).toBe(false);
  expect(stores.useStores({})).toBe(false);
  expect(stores.useStores(data)).toBe(true);
  const [x, z] = data.signs.find((r) => !r[6]);
  expect(stores.storeAt(x, z)).toBe(true);
  const near = stores.storesNear(x, z, 40, 3);
  expect(near.length).toBeGreaterThan(0);
  expect(near.length).toBeLessThanOrEqual(3);
  expect(stores.storeAt(99999, 99999)).toBe(false);
});

test("a mapped business takes over a baked fictional board on its wall", async () => {
  const T = await import(stage.path("three.js"));
  stores.useStores(structuredClone(data));
  const [x, z, , yaw] = data.signs.find((r) => !r[6] && r[2] < 3);
  const nx = Math.sin(yaw),
    nz = Math.cos(yaw);
  // a 6 m board 0.6 m out from the wall, 3.15 to 4.28 m up, facing the street.
  const cx = x + nx * 0.43,
    cz = z + nz * 0.43;
  const rx = nz * 3,
    rz = -nx * 3;
  const corner = (side, y) => [cx + rx * side, y, cz + rz * side];
  const quad = [corner(-1, 4.28), corner(-1, 3.15), corner(1, 4.28), corner(1, 4.28), corner(-1, 3.15), corner(1, 3.15)];
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(quad.flat(), 3));
  const scene = new T.Scene();
  scene.add(new T.Mesh(geometry, new T.MeshStandardMaterial({ name: "shop3" })));
  expect(stores.adoptBoards(scene)).toBe(1);
  const p = geometry.attributes.position.array;
  // the board folds to a point.
  for (let i = 3; i < p.length; i += 3) expect([p[i], p[i + 1], p[i + 2]]).toEqual([p[0], p[1], p[2]]);
  // and the nearest name moves onto its plane, at its height and width.
  const moved = stores.storesNear(cx, cz, 2, 1);
  expect(moved.length).toBe(1);
  stores.useStores(data);
});

function recorder() {
  const drawn = [];
  const state = { font: "", fillStyle: "" };
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key === "fillText") return (text) => drawn.push({ text, font: target.font });
      if (key === "measureText") return (text) => ({ width: text.length * 10 });
      if (key in target) return target[key];
      if (key === "createLinearGradient") return () => ({ addColorStop() {} });
      return () => {};
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  return { ctx, drawn };
}

test("fascias draw the real name, bangla in the bundled face, for every style", () => {
  for (const style of art.styleNames) {
    const { ctx, drawn } = recorder();
    art.drawFascia(ctx, 500, 100, "Prince Pharma", "প্রিন্স ফার্মা", style);
    expect(drawn.map((d) => d.text)).toEqual(["Prince Pharma", "প্রিন্স ফার্মা"]);
    expect(drawn[1].font).toContain("Dhaka Bangla");
  }
  const { ctx, drawn } = recorder();
  art.drawRoof(ctx, 1000, 120, "Navana Tower", "");
  expect(drawn.map((d) => d.text)).toEqual(["NAVANA TOWER"]);
});

test("chains get the plain category style, not a brand's", () => {
  const source = readFileSync(join(here, "deck/stores-art.js"), "utf8") + readFileSync(join(here, "deck/stores.js"), "utf8");
  for (const brand of ["KFC", "Pizza Hut", "Aarong", "Bata", "Shwapno", "logo"])
    expect(source.toLowerCase()).not.toContain(brand.toLowerCase() + '"');
});
