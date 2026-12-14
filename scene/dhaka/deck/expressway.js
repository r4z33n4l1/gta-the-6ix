import * as T from "./three.js";
import { decks, lanes as laneInfo } from "./expressway-decks.js";
import { Builder, flat, place, signTexture, signPlane, release } from "./transit-kit.js";
import { sunlight } from "./time.js";

// the dhaka elevated expressway and its ramps around the district, drawn from
// openstreetmap (scene/dhaka/transit/collect.py). the drivable carriageways
// come from expressway.bin, the same rows rust drives on (gardiner.rs), and sit
// on the same datum: the ground at each end, straight between them. the other
// raised ways nearby are drawn from expressway-decks.js on the regional ground.

const TILE = 420;
const DEPTH = 1.7; // deck slab
const PARAPET = 0.95;
const DESTINATIONS = { Mohakhali: "মহাখালী", Kuril: "কুড়িল", Tejgaon: "তেজগাঁও", Banani: "বনানী", Kakoli: "কাকলী" };
const colour = {
  asphalt: "#3b3e42",
  line: "#e9e6da",
  yellow: "#e3b53c",
  concrete: "#b9b4a8",
  shade: "#8e8a80",
  barrier: "#d2cec3",
  steel: "#5d646a",
};

// the drivable carriageways, as rust reads them: x, z, rise, half width.
export function readLanes(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x31455844) throw Error("Unknown expressway data");
  const lanes = [];
  let at = 8;
  for (let i = 0; i < view.getUint32(4, true); i++) {
    const count = view.getUint32(at, true);
    at += 4;
    const rows = [];
    for (let k = 0; k < count; k++, at += 16)
      rows.push([0, 4, 8, 12].map((o) => view.getFloat32(at + o, true)));
    lanes.push({ ...laneInfo[i], rows });
  }
  return lanes;
}

// a carriageway's deck height at each row, as gardiner.rs computes it.
export function laneHeights(rows, height) {
  const spans = [0];
  for (let i = 1; i < rows.length; i++) spans.push(spans[i - 1] + Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]));
  const total = spans.at(-1);
  const a = height(rows[0][0], rows[0][1]),
    b = height(rows.at(-1)[0], rows.at(-1)[1]);
  return rows.map((r, i) => a + (b - a) * (spans[i] / total) + r[2]);
}

export async function expressway({ scene, data, height, signal }) {
  const response = await fetch(new URL("expressway.bin", import.meta.url), { signal });
  if (!response.ok) throw Error("Missing expressway.bin");
  const lanes = readLanes(await response.arrayBuffer());
  const group = new T.Group();
  group.name = "Dhaka Elevated Expressway";
  scene.add(group);
  const material = flat({ roughness: 0.86, side: T.DoubleSide });
  const glow = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const tiles = new Map();
  const tile = (x, z) => {
    const key = Math.floor(x / TILE) * 4096 + Math.floor(z / TILE);
    if (!tiles.has(key)) tiles.set(key, { x: (Math.floor(x / TILE) + 0.5) * TILE, z: (Math.floor(z / TILE) + 0.5) * TILE, solid: new Builder(), lamps: new Builder() });
    return tiles.get(key);
  };

  // every raised polyline as { x, z, y, rise, half } rows. landmarks.js draws
  // the hatirjheel bridge decks, so their carriageways are indexed for the
  // regional roads and traffic but not drawn here.
  const ribbons = [];
  for (const lane of lanes) {
    const ys = laneHeights(lane.rows, height);
    ribbons.push({ name: lane.name, lane, drawn: lane.kind !== "bridge", rows: lane.rows.map((r, i) => ({ x: r[0], z: r[1], y: ys[i], rise: r[2], half: r[3] + 0.5 })) });
  }
  for (const deck of decks)
    ribbons.push({ name: deck.name, drawn: true, rows: deck.points.map(([x, z, h]) => ({ x, z, y: height(x, z) + h, rise: h, half: deck.w / 2 })) });

  // a spatial index of the raised centreline for the regional road renderer.
  const cells = new Map();
  const cell = (x, z) => Math.floor(x / 40) * 65536 + Math.floor(z / 40);
  for (const ribbon of ribbons)
    for (let i = 1; i < ribbon.rows.length; i++) {
      const a = ribbon.rows[i - 1],
        b = ribbon.rows[i];
      if (Math.max(a.rise, b.rise) < 0.5) continue;
      const key = cell((a.x + b.x) / 2, (a.z + b.z) / 2);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([a, b]);
    }
  function nearest(x, z) {
    let best = null;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [a, b] of cells.get(cell(x, z) + i * 65536 + j) ?? []) {
          const dx = b.x - a.x,
            dz = b.z - a.z,
            l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
          const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
          if (!best || d < best.d) best = { d, y: a.y + (b.y - a.y) * t, rise: a.rise + (b.rise - a.rise) * t };
        }
    return best;
  }

  for (const ribbon of ribbons) if (ribbon.drawn) build(ribbon);
  for (const t of tiles.values()) {
    if (!t.solid.empty) group.add((t.mesh = t.solid.mesh(material)));
    if (!t.lamps.empty) group.add((t.glow = t.lamps.mesh(glow)));
    t.solid = t.lamps = null;
  }
  for (const lane of lanes) if (lane.kind !== "bridge") gantry(lane);

  function build({ rows, lane }) {
    let run = 0;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1],
        b = rows[i];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      run += length;
      if (Math.max(a.rise, b.rise) < 0.25 || !length) continue;
      const { solid, lamps } = tile((a.x + b.x) / 2, (a.z + b.z) / 2);
      const nx = -(b.z - a.z) / length,
        nz = (b.x - a.x) / length;
      const edge = (p, side, out = 0, up = 0) => [p.x + nx * side * (p.half + out), p.y + up, p.z + nz * side * (p.half + out)];
      // road surface, then the white edge lines and a dashed lane line.
      solid.quad(colour.asphalt, edge(a, 1), edge(a, -1), edge(b, -1), edge(b, 1));
      for (const side of [1, -1]) {
        const inner = side > 0 ? -0.55 : -0.55;
        const l = [edge(a, side, inner, 0.02), edge(b, side, inner, 0.02), edge(b, side, inner - 0.16, 0.02), edge(a, side, inner - 0.16, 0.02)];
        if (side > 0) solid.quad(colour.line, l[3], l[0], l[1], l[2]);
        else solid.quad(colour.line, l[0], l[3], l[2], l[1]);
      }
      if (a.half > 4 && Math.floor(run / 6) % 2 === 0) {
        const m = (p, o) => [p.x + nx * o, p.y + 0.02, p.z + nz * o];
        solid.quad(colour.line, m(a, 0.08), m(a, -0.08), m(b, -0.08), m(b, 0.08));
      }
      // fascia, soffit and parapets.
      for (const side of [1, -1]) {
        const top = [edge(a, side, 0.45, PARAPET), edge(b, side, 0.45, PARAPET)];
        const outerTop = [edge(a, side, 0.45, PARAPET), edge(b, side, 0.45, PARAPET)];
        const innerTop = [edge(a, side, 0.05, PARAPET), edge(b, side, 0.05, PARAPET)];
        const innerFoot = [edge(a, side, 0, 0), edge(b, side, 0, 0)];
        const outerFoot = [edge(a, side, 0.45, -DEPTH), edge(b, side, 0.45, -DEPTH)];
        const wind = (p, q, r, s) => (side > 0 ? solid.quad(colour.barrier, p, q, r, s) : solid.quad(colour.barrier, q, p, s, r));
        wind(innerFoot[1], innerFoot[0], innerTop[0], innerTop[1]);
        wind(innerTop[1], innerTop[0], top[0], top[1]);
        const face = (p, q, r, s) => (side > 0 ? solid.quad(colour.concrete, p, q, r, s) : solid.quad(colour.concrete, q, p, s, r));
        face(outerFoot[0], outerFoot[1], outerTop[1], outerTop[0]);
      }
      solid.quad(colour.shade, edge(a, -1, 0.45, -DEPTH), edge(a, 1, 0.45, -DEPTH), edge(b, 1, 0.45, -DEPTH), edge(b, -1, 0.45, -DEPTH));
      // piers every 32 m where the deck clears a lorry.
      const ground = (p) => height(p.x, p.z);
      if (Math.floor((run - length) / 32) !== Math.floor(run / 32) && b.rise > 4.2) {
        const g = ground(b);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        const columns = b.half > 5 ? [-b.half * 0.45, b.half * 0.45] : [0];
        for (const o of columns)
          solid.cylinder(colour.concrete, 0.85, b.y - DEPTH - g + 0.05, place(b.x + nx * o, g - 0.05, b.z + nz * o), 12);
        solid.box(colour.shade, b.half * 2 + 0.6, 1.1, 2.2, place(b.x, b.y - DEPTH - 1.05, b.z, yaw));
      }
      // lamp columns on alternate parapets every 48 m.
      if (Math.floor((run - length) / 48) !== Math.floor(run / 48) && b.rise > 2) {
        const side = Math.floor(run / 48) % 2 ? 1 : -1;
        const foot = edge(b, side, 0.25, PARAPET);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        solid.cylinder(colour.steel, 0.09, 8.5, place(foot[0], foot[1], foot[2]), 6);
        const head = [foot[0] - nx * side * 1.5, foot[1] + 8.4, foot[2] - nz * side * 1.5];
        solid.box(colour.steel, 0.1, 0.1, 1.6, place((foot[0] + head[0]) / 2, head[1], (foot[2] + head[2]) / 2, yaw + Math.PI / 2));
        lamps.box("#ffe2b0", 0.7, 0.16, 0.38, place(head[0], head[1] - 0.16, head[2], yaw));
      }
    }
  }

  // a green gantry with the expressway and the carriageway's destination,
  // where the ramp reaches the main deck.
  function gantry(lane) {
    const ys = laneHeights(lane.rows, height);
    const i = lane.rows.findIndex((r) => r[2] > 10);
    if (i < 0) return;
    const k = Math.min(lane.rows.length - 2, i + 24);
    const [x, z, , half] = lane.rows[k];
    const [u, v] = lane.rows[k + 1];
    const yaw = Math.atan2(u - x, v - z);
    const y = ys[k];
    const to = lane.name.split(" to ").at(-1);
    const frame = new Builder();
    const nx = Math.cos(yaw),
      nz = -Math.sin(yaw);
    for (const side of [1, -1]) frame.box(colour.steel, 0.35, 7.2, 0.35, place(x + nx * side * (half + 0.9), y, z + nz * side * (half + 0.9)));
    frame.box(colour.steel, half * 2 + 2.2, 0.35, 0.35, place(x, y + 6.9, z, yaw));
    const steel = frame.mesh(flat({ side: T.DoubleSide }));
    const sign = signPlane(signTexture({ en: to + " · " + lane.direction, bn: DESTINATIONS[to], colour: "#0b6a3c", badge: "E" }), Math.min(half * 2 + 1.5, 9), 2.3);
    sign.position.set(x, y + 5.6, z);
    sign.rotation.y = yaw + Math.PI;
    const name = signPlane(signTexture({ en: "Dhaka Elevated Expressway", bn: "ঢাকা এলিভেটেড এক্সপ্রেসওয়ে", colour: "#0b6a3c" }), Math.min(half * 2 + 1.5, 9), 1.6);
    name.position.set(x, y + 3.8, z);
    name.rotation.y = yaw + Math.PI;
    group.add(steel, sign, name);
  }

  const replaced = new Map();
  let last = { x: Infinity, z: Infinity };
  const result = {
    lanes,
    // the regional road graph hands each raised expressway edge to this deck.
    replaces(r, k) {
      let edges = replaced.get(r);
      if (!edges) replaced.set(r, (edges = new Map()));
      if (!edges.has(k)) {
        const road = data?.roads?.[r];
        const line = road?.[4];
        let hit = false;
        if (line && road[2] > 0) {
          const x = (line[k] + line[k + 2]) / 2,
            z = (line[k + 1] + line[k + 3]) / 2;
          const near = nearest(x, z);
          hit = !!near && near.d < 6 && near.rise > 0.5;
        }
        edges.set(k, hit);
      }
      return edges.get(k);
    },
    // regional traffic on a replaced edge rides the drawn deck.
    rise(r, k, t, x, z) {
      if (x == null || !result.replaces(r, k)) return undefined;
      const near = nearest(x, z);
      return near && near.d < 8 ? near.y - height(x, z) : undefined;
    },
    update(p, flight, kind, hour) {
      if (Math.hypot(p.x - last.x, p.z - last.z) > 60 || flight) {
        last = { x: p.x, z: p.z };
        const reach = flight ? 9000 : 3200;
        for (const t of tiles.values()) {
          const show = Math.hypot(t.x - p.x, t.z - p.z) < reach;
          if (t.mesh) t.mesh.visible = show;
          if (t.glow) t.glow.visible = show;
        }
      }
      glow.color.setScalar(0.12 + 0.88 * sunlight(hour ?? 12).lights);
    },
    dispose() {
      release(group);
      material.dispose();
      glow.dispose();
    },
  };
  signal?.addEventListener("abort", () => result.dispose(), { once: true });
  return result;
}
