import * as T from "./three.js";
import { fontReady } from "./signs.js";
import { mobile } from "./mobile.js";
import { drawFascia, drawRoof, styleNames } from "./stores-art.js";

// real shop, restaurant, bank and building names on dhaka's walls. the data is
// stores.json, built by scene/dhaka/stores/collect.py from openstreetmap and
// overture maps places, with every sign already placed on a street-facing wall
// in game metres. only the signs near the camera are drawn: two canvas atlases
// (fascias and rooftop names) and one merged mesh each, rebuilt as the player
// moves. a missing or late stores.json leaves the streets as they were.

const CELL = 100;

// slots are fixed rectangles in a square-ish atlas; a sign uses the top part of
// its slot that matches its own aspect, so nothing is stretched.
const tiers = {
  fascia: { reach: 150, ...(mobile ? { cols: 4, rows: 16, sw: 256, sh: 64 } : { cols: 4, rows: 16, sw: 512, sh: 128 }) },
  roof: { reach: 950, ...(mobile ? { cols: 2, rows: 8, sw: 512, sh: 64 } : { cols: 2, rows: 16, sw: 1024, sh: 128 }) },
};
const MOVE = 22; // metres the camera travels before the near set is chosen again
const DRAWS = 14; // signs painted per frame at most, so a fast drive never hitches

let rows = null; // [x, z, y, yaw, w, h, roof, style, name]
let names = [];
const grid = new Map();
const key = (i, j) => i * 100003 + j;

// take a parsed stores.json. returns false when it holds no signs.
export function useStores(data) {
  if (!data?.signs?.length || !data?.names) return false;
  rows = data.signs;
  names = data.names;
  index(rows);
  return true;
}

function index(signs) {
  grid.clear();
  signs.forEach((s, n) => {
    const k = key(Math.floor(s[0] / CELL), Math.floor(s[1] / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(n);
  });
}

function around(x, z, reach, roof) {
  const out = [];
  const r = Math.ceil(reach / CELL);
  const ci = Math.floor(x / CELL),
    cj = Math.floor(z / CELL);
  for (let i = ci - r; i <= ci + r; i++)
    for (let j = cj - r; j <= cj + r; j++)
      for (const n of grid.get(key(i, j)) ?? []) {
        const s = rows[n];
        if (!!s[6] !== roof) continue;
        const d = (s[0] - x) ** 2 + (s[1] - z) ** 2;
        if (d < reach * reach) out.push([d, n]);
      }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((p) => p[1]);
}

// a real fascia within this distance replaces road-life's generic shopfront.
export function storeAt(x, z, distance = 9) {
  if (!rows) return false;
  const i0 = Math.floor(x / CELL),
    j0 = Math.floor(z / CELL);
  for (let i = i0 - 1; i <= i0 + 1; i++)
    for (let j = j0 - 1; j <= j0 + 1; j++)
      for (const n of grid.get(key(i, j)) ?? []) {
        const s = rows[n];
        if (!s[6] && (s[0] - x) ** 2 + (s[1] - z) ** 2 < distance * distance) return true;
      }
  return false;
}

// the nearest mapped businesses, for the hud line.
export function storesNear(x, z, reach = 40, count = 3) {
  if (!rows) return [];
  const seen = new Set();
  const out = [];
  for (const n of around(x, z, reach, false)) {
    const [en, bn] = names[rows[n][8]];
    const text = en || bn;
    if (seen.has(text)) continue;
    seen.add(text);
    out.push({ en, bn, style: styleNames[rows[n][7]] });
    if (out.length >= count) break;
  }
  return out;
}

function tier(kind, material) {
  const t = tiers[kind];
  const canvas = document.createElement("canvas");
  canvas.width = t.cols * t.sw;
  canvas.height = t.rows * t.sh;
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  map.flipY = false;
  material.map = map;
  material.emissiveMap = map;
  const slots = t.cols * t.rows;
  const geometry = new T.BufferGeometry();
  // the deck's three.js bundle exports only what the game uses: no BufferAttribute or Sphere.
  const position = new T.Float32BufferAttribute(new Float32Array(slots * 12), 3);
  const normal = new T.Float32BufferAttribute(new Float32Array(slots * 12), 3);
  const uv = new T.Float32BufferAttribute(new Float32Array(slots * 8), 2);
  for (const a of [position, normal, uv]) a.setUsage(35048); // gl.DYNAMIC_DRAW
  const order = [];
  for (let q = 0; q < slots; q++) order.push(...[0, 2, 1, 2, 3, 1].map((v) => v + q * 4));
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  geometry.setAttribute("uv", uv);
  geometry.setIndex(order);
  geometry.setDrawRange(0, 0);
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "dhaka-stores-" + kind;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return {
    ...t,
    kind,
    roof: kind === "roof",
    canvas,
    ctx: canvas.getContext("2d"),
    map,
    mesh,
    slots,
    held: new Map(), // sign -> slot
    free: Array.from({ length: slots }, (_, i) => slots - 1 - i),
    pending: [],
    dirty: false,
  };
}

// the part of a slot a sign of this aspect uses, in pixels.
function extent(t, w, h) {
  const tall = Math.min(t.sh, Math.round((t.sw * h) / w));
  const wide = tall < t.sh ? t.sw : Math.min(t.sw, Math.round((t.sh * w) / h));
  return [wide, tall];
}

function paint(t, n, slot) {
  const s = rows[n];
  const [en, bn] = names[s[8]];
  const [pw, ph] = extent(t, s[4], s[5]);
  const x = (slot % t.cols) * t.sw,
    y = Math.floor(slot / t.cols) * t.sh;
  const c = t.ctx;
  c.save();
  c.clearRect(x, y, t.sw, t.sh);
  c.beginPath();
  c.rect(x + 1, y + 1, pw - 2, ph - 2);
  c.clip();
  c.translate(x + 1, y + 1);
  if (t.roof) drawRoof(c, pw - 2, ph - 2, en, bn ?? "");
  else drawFascia(c, pw - 2, ph - 2, en, bn ?? "", styleNames[s[7]]);
  c.restore();
  t.dirty = true;
}

function select(t, x, z) {
  const want = around(x, z, t.reach, t.roof).slice(0, t.slots);
  const keep = new Set(want);
  for (const [n, slot] of t.held)
    if (!keep.has(n)) {
      t.held.delete(n);
      t.free.push(slot);
    }
  t.pending = want.filter((n) => !t.held.has(n));
}

function fill(t, budget) {
  let painted = 0;
  while (t.pending.length && t.free.length && painted < budget) {
    const n = t.pending.shift();
    const slot = t.free.pop();
    paint(t, n, slot);
    t.held.set(n, slot);
    painted++;
  }
  // upload the atlas once per batch, when the queue is drained. until then the
  // gpu copy and the mesh both still show the previous set, so nothing mismatches.
  if (!t.dirty || (t.pending.length && t.free.length)) return painted;
  t.dirty = false;
  t.map.needsUpdate = true;
  const { position, normal, uv } = t.mesh.geometry.attributes;
  let q = 0;
  const W = t.cols * t.sw,
    H = t.rows * t.sh;
  for (const [n, slot] of t.held) {
    const [x, z, y, yaw, w, h] = rows[n];
    const nx = Math.sin(yaw),
      nz = Math.cos(yaw);
    // reading right, for a viewer facing the wall: (nz, -nx).
    const rx = nz * (w / 2),
      rz = -nx * (w / 2);
    position.array.set([x - rx, y + h, z - rz, x + rx, y + h, z + rz, x - rx, y, z - rz, x + rx, y, z + rz], q * 12);
    normal.array.set([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], q * 12);
    const [pw, ph] = extent(t, w, h);
    const u0 = ((slot % t.cols) * t.sw + 1.5) / W,
      v0 = (Math.floor(slot / t.cols) * t.sh + 1.5) / H;
    const u1 = u0 + (pw - 3) / W,
      v1 = v0 + (ph - 3) / H;
    uv.array.set([u0, v0, u1, v0, u0, v1, u1, v1], q * 8);
    q++;
  }
  for (const a of [position, normal, uv]) a.needsUpdate = true;
  t.mesh.geometry.setDrawRange(0, q * 6);
  return painted;
}

// the district bakes original tea shops with fictional fascias (materials shop0
// to shop7). where a real business is mapped on the same wall, its name takes
// the board's place and the fictional board folds away. walls with no mapped
// business keep theirs. returns the number of boards replaced.
export function adoptBoards(scene) {
  if (!rows || !scene) return 0;
  scene.updateMatrixWorld?.(true);
  const boards = [];
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  scene.traverse((mesh) => {
    if (!mesh.isMesh || !/^shop[0-7]$/.test(mesh.material?.name ?? "")) return;
    const geometry = mesh.geometry;
    const position = geometry.attributes.position;
    const order = geometry.index ? geometry.index.array : Array.from({ length: position.count }, (_, i) => i);
    // a board is two triangles in one plane; gather triangles by plane and place.
    const groups = [];
    for (let t = 0; t + 2 < order.length; t += 3) {
      const ids = [order[t], order[t + 1], order[t + 2]];
      const [p, q, r] = ids.map((i, k) => [a, b, c][k].fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).clone());
      const nx = (q.y - p.y) * (r.z - p.z) - (q.z - p.z) * (r.y - p.y);
      const nz = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      const length = Math.hypot(nx, nz);
      if (length < 1e-6) continue;
      const cx = (p.x + q.x + r.x) / 3,
        cz = (p.z + q.z + r.z) / 3;
      let group = groups.find((g) => Math.hypot(g.cx - cx, g.cz - cz) < 4 && g.nx * nx + g.nz * nz > 0.95 * length);
      if (!group) groups.push((group = { cx, cz, nx: nx / length, nz: nz / length, ids: new Set(), points: [] }));
      ids.forEach((i) => group.ids.add(i));
      group.points.push(p, q, r);
    }
    for (const g of groups) boards.push({ ...g, mesh });
  });
  let adopted = 0;
  const taken = new Set();
  for (const board of boards) {
    // the board spans its points along the wall; its outward side faces the street.
    const ax = board.nz,
      az = -board.nx;
    const along = board.points.map((p) => p.x * ax + p.z * az);
    const lo = Math.min(...along),
      hi = Math.max(...along);
    const ys = board.points.map((p) => p.y);
    const centre = (lo + hi) / 2;
    const plane = board.points[0].x * board.nx + board.points[0].z * board.nz;
    let best = -1,
      score = Infinity;
    for (const n of around(board.cx, board.cz, 14, false)) {
      if (taken.has(n)) continue;
      const s = rows[n];
      const nx = Math.sin(s[3]),
        nz = Math.cos(s[3]);
      // the same wall: parallel, facing the same way, within a metre of the plane.
      const facing = nx * board.nx + nz * board.nz;
      if (Math.abs(facing) < 0.94 || Math.abs(s[0] * board.nx + s[1] * board.nz - plane) > 1.2) continue;
      const d = Math.abs(s[0] * ax + s[1] * az - centre) + (s[2] > 3 ? 4 : 0);
      if (d < score) {
        score = d;
        best = n;
      }
    }
    if (best < 0) continue;
    taken.add(best);
    const s = rows[best];
    // the triangle winding gives the board's front; the sign shares its plane.
    const front = Math.sign(Math.sin(s[3]) * board.nx + Math.cos(s[3]) * board.nz) || 1;
    const nx = board.nx * front,
      nz = board.nz * front;
    const x = (centre * ax + plane * board.nx) + nx * 0.03,
      z = (centre * az + plane * board.nz) + nz * 0.03;
    rows[best] = [x, z, Math.min(...ys) + 0.02, Math.atan2(nx, nz), hi - lo - 0.04, Math.max(...ys) - Math.min(...ys) - 0.04, 0, s[7], s[8]];
    // fold the fictional board to a point so nothing of its lettering shows.
    const position = board.mesh.geometry.attributes.position;
    const first = board.ids.values().next().value;
    for (const i of board.ids) position.setXYZ(i, position.getX(first), position.getY(first), position.getZ(first));
    position.needsUpdate = true;
    adopted++;
  }
  if (adopted) index(rows);
  return adopted;
}

// the hud's credit line names up to three businesses beside the road.
function showNearby(x, z) {
  const line = typeof document !== "undefined" ? document.querySelector?.(".dhaka-nearby") : null;
  if (!line) return;
  const near = storesNear(x, z, 45, 3);
  line.textContent = near.length ? "Near " + near.map((p) => p.en || p.bn).join(" · ") : "";
}

// add the sign meshes now so the time of day finds their materials, then load
// the names. returns the group; it disposes with the scene.
export function addStores(scene) {
  const group = new T.Group();
  group.name = "dhaka-stores";
  group.matrixAutoUpdate = false;
  // "shopfront" is the name time.js brightens at dusk.
  const fasciaMaterial = new T.MeshStandardMaterial({
    name: "shopfront",
    roughness: 0.55,
    metalness: 0.05,
    emissive: 0xfff1dc,
    emissiveIntensity: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const roofMaterial = new T.MeshStandardMaterial({
    name: "shopfront",
    roughness: 0.6,
    emissive: 0xfff4e0,
    emissiveIntensity: 0.3,
    alphaTest: 0.45,
    transparent: false,
  });
  const fascia = tier("fascia", fasciaMaterial);
  const roof = tier("roof", roofMaterial);
  const both = [fascia, roof];
  for (const t of both) group.add(t.mesh);
  scene.add(group);
  let last = null;
  let ready = false;
  const look = new T.Vector3();
  fascia.mesh.onBeforeRender = (renderer, _scene, camera) => {
    if (!ready || !camera?.isPerspectiveCamera) return;
    camera.getWorldPosition(look);
    if (!last || Math.hypot(look.x - last[0], look.z - last[1]) > MOVE) {
      last = [look.x, look.z];
      for (const t of both) select(t, look.x, look.z);
      showNearby(look.x, look.z);
    }
    let budget = DRAWS;
    for (const t of both) budget -= fill(t, budget);
  };
  fetch(new URL("stores.json", import.meta.url))
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      ready = useStores(data);
      if (ready) adoptBoards(scene);
    })
    .catch(() => {});
  // repaint once the bundled bangla face lands, so no sign keeps a fallback glyph.
  fontReady.then((fresh) => {
    if (!fresh) return;
    for (const t of both) {
      for (const [n, slot] of t.held) paint(t, n, slot);
    }
  });
  return group;
}
