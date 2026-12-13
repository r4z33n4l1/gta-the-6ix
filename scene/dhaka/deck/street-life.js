// roadside life along dhaka's footpaths: tea stalls with their benches and
// kettles, fruit and snack carts, and ranks of parked rickshaws. sites are
// laid out once from the surveyed roads, set back against the building line
// so walkers pass in front, and drawn as one instanced batch per model.
// local axes: +z faces the road, +x along the kerb, y up.
import * as T from "./three.js";
import { hash, kit, parkedRickshaw, rickshawPalettes } from "./fleet.js";
import { roadClass } from "./street.js";

const TAU = Math.PI * 2;
const left = (dx, dz) => [dz, -dx];

// --------------------------------------------------------------- models

export function teaStall(seed = 1) {
  const k = kit();
  const wood = 0x7a4b2a,
    dark = 0x4a2e1a;
  // the counter: a wooden box with a plank top and painted front.
  k.box(1.5, 0.9, 0.7, wood, [0, 0.45, 0]);
  k.box(1.6, 0.05, 0.78, dark, [0, 0.92, 0.02]);
  k.box(1.4, 0.3, 0.01, [0x1f8a8c, 0xc4232c, 0xf2a21b][Math.floor(hash(seed, 3) * 3)], [0, 0.62, 0.356]);
  // a kerosene stove, a kettle and a pot of milk tea.
  k.cylinder(0.12, 0.14, 0.12, 8, 0x2a2a2a, [-0.45, 1.0, 0.05]);
  k.cylinder(0.1, 0.12, 0.16, 8, 0xc9ccd1, [-0.45, 1.14, 0.05]);
  k.rod([-0.36, 1.18, 0.05], [-0.26, 1.24, 0.08], 0.015, 0xc9ccd1, 4);
  k.cylinder(0.12, 0.12, 0.14, 8, 0x9a9ea4, [-0.12, 1.02, 0.05]);
  // glass jars of biscuits and cake in a row, small cups at the front.
  for (let i = 0; i < 4; i++) {
    k.cylinder(0.075, 0.075, 0.22, 7, 0xb9d3e0, [0.12 + i * 0.17, 1.06, -0.12]);
    k.cylinder(0.078, 0.078, 0.03, 7, [0xd7263d, 0xf6c312, 0x1f9d55, 0x2f6fbf][i], [0.12 + i * 0.17, 1.18, -0.12]);
    k.cylinder(0.055, 0.055, 0.1, 7, [0xd9a441, 0xf2e2b8, 0x8a5a33, 0xf28c1b][(i + 1) % 4], [0.12 + i * 0.17, 1.02, -0.12]);
  }
  for (let i = 0; i < 6; i++) k.cylinder(0.03, 0.025, 0.06, 6, 0xf4f4ef, [0.0 + i * 0.1, 0.98, 0.25]);
  // banana bunches and crisp packets hanging from the roof bar.
  k.rod([-0.75, 1.75, 0.3], [0.75, 1.75, 0.3], 0.015, 0x55585c, 4);
  for (let i = 0; i < 7; i++) k.box(0.1, 0.18, 0.02, [0xf6c312, 0xd7263d, 0x2f6fbf, 0x1f9d55, 0xe0388f][i % 5], [-0.6 + i * 0.2, 1.62, 0.3]);
  k.ball(0.12, 0xe8c547, [0.62, 1.55, 0.25], [0.8, 1.3, 0.8]);
  // four poles and a sloping tarp roof.
  for (const x of [-0.78, 0.78]) for (const z of [-0.4, 0.45]) k.rod([x, 0, z], [x, z > 0 ? 1.95 : 2.15, z], 0.025, 0x55585c, 4);
  k.put(new T.BoxGeometry(1.9, 0.04, 1.3), [0x2f6fbf, 0xd7263d, 0x2b6e4f][Math.floor(hash(seed, 5) * 3)], [0, 2.08, 0.05], [-0.16, 0, 0]);
  // the long bench in front where customers sit.
  k.box(1.6, 0.05, 0.3, wood, [0, 0.42, 1.05]);
  for (const x of [-0.7, 0.7]) k.box(0.05, 0.42, 0.26, dark, [x, 0.21, 1.05]);
  return k.build();
}

export function fruitCart(seed = 1) {
  const k = kit();
  const wood = 0x8a5a33;
  // a wooden tray on two bicycle wheels with a front prop and handles.
  k.box(1.7, 0.08, 1.0, wood, [0, 0.78, 0]);
  for (const side of [-1, 1]) k.box(1.7, 0.12, 0.04, 0x5e3b20, [0, 0.86, side * 0.5]);
  for (const side of [-1, 1]) {
    k.ring(0.32, 0.025, 0x1b1b1d, [side * 0.5, 0.34, 0], [0, Math.PI / 2, 0], 4, 14);
    k.rod([side * 0.5, 0.34, 0], [side * 0.45, 0.76, 0], 0.02, 0x55585c, 4);
  }
  k.rod([0.85, 0.75, 0.3], [1.3, 0.9, 0.3], 0.02, 0x55585c, 4);
  k.rod([0.85, 0.75, -0.3], [1.3, 0.9, -0.3], 0.02, 0x55585c, 4);
  k.rod([-0.8, 0.76, 0], [-0.8, 0, 0], 0.03, 0x55585c, 4);
  // piles of fruit: mounds of oranges, green guava, mangoes and bananas.
  const fruits = [0xf28c1b, 0x9bd13a, 0xf2c230, 0xd7263d, 0x6a2a9c];
  for (let pile = 0; pile < 4; pile++) {
    const x = -0.6 + pile * 0.4,
      colour = fruits[(pile + Math.floor(hash(seed, 7) * 5)) % 5];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      k.ball(0.07, colour, [x + Math.cos(a) * 0.1, 0.88, Math.sin(a) * 0.22], undefined, 6, 4);
    }
    k.ball(0.075, colour, [x, 0.98, 0], undefined, 6, 4);
  }
  // a big parasol against the sun and rain.
  k.rod([0, 0.82, 0], [0, 2.3, 0], 0.02, 0xd5d8dc, 4);
  k.put(new T.CylinderGeometry(0.02, 1.1, 0.35, 8, 1, true), [0xd7263d, 0x2b6e4f, 0x2f6fbf][Math.floor(hash(seed, 9) * 3)], [0, 2.3, 0]);
  return k.build();
}

export function snackCart(seed = 1) {
  const k = kit();
  // a jhalmuri and fuchka cart: a glass case on a blue box with a red trim.
  const paint = [0x1f5e8c, 0x1f8a3b, 0xc4232c][Math.floor(hash(seed, 3) * 3)];
  k.box(1.3, 0.6, 0.7, paint, [0, 0.62, 0]);
  k.box(1.32, 0.06, 0.72, 0xf6c312, [0, 0.94, 0]);
  k.box(1.1, 0.5, 0.5, 0xb9d3e0, [0, 1.22, -0.02]);
  k.box(1.12, 0.03, 0.52, 0xc9ccd1, [0, 1.48, -0.02]);
  for (let i = 0; i < 5; i++) k.ball(0.09, [0xe8c27a, 0xd9a441, 0xf2e2b8][i % 3], [-0.4 + i * 0.2, 1.08, -0.02], [1, 0.7, 1], 6, 4);
  // a tin of puffed rice, a bowl and the wheels.
  k.cylinder(0.14, 0.14, 0.3, 8, 0xc9ccd1, [0.5, 1.12, 0.22]);
  k.cylinder(0.14, 0.08, 0.08, 8, 0xd9dcdf, [-0.45, 1.0, 0.22]);
  for (const side of [-1, 1]) k.ring(0.22, 0.03, 0x1b1b1d, [side * 0.5, 0.24, 0.3], [0, Math.PI / 2, 0], 4, 12);
  k.rod([-0.6, 0.32, -0.3], [-0.6, 0, -0.3], 0.03, 0x55585c, 4);
  return k.build();
}

// -------------------------------------------------------------- sites

// a coarse index of building outlines, to keep stalls on open ground.
function buildingIndex(buildings = []) {
  const cell = 40,
    cells = new Map();
  for (const ring of buildings) {
    if (!ring?.length) continue;
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const [x, z] of ring) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++)
      for (let b = Math.floor(z0 / cell); b <= Math.floor(z1 / cell); b++) {
        const k = a * 4096 + b;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(ring);
      }
  }
  return (x, z) => {
    const list = cells.get(Math.floor(x / cell) * 4096 + Math.floor(z / cell));
    if (!list) return false;
    for (const ring of list) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i],
          [xj, zj] = ring[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  };
}

const KINDS = ["tea", "fruit", "snack", "rank"];
// sites per 100 m of kerb at the busiest setting.
export const SITES_PER_100M = 1.4;

// stall sites along both kerbs of every side and main road, about one per
// seventy metres, set back 2.6 m from the kerb and clear of the junctions.
export function stallSites(roads, { stops = [], buildings, every = 100 / SITES_PER_100M } = {}) {
  const inside = buildingIndex(buildings);
  const sites = [];
  for (const road of roads) {
    if (!road.width || road.width < 5 || /ramp|flyover|bridge/i.test(road.name ?? "")) continue;
    const main = roadClass(road.width, road.one) === "main";
    for (const side of road.one ? [1] : [1, -1]) {
      let walked = 0;
      for (let i = 1; i < road.points.length; i++) {
        const [ax, az] = road.points[i - 1],
          [bx, bz] = road.points[i];
        const d = Math.hypot(bx - ax, bz - az);
        if (d < 30) {
          walked += d;
          continue;
        }
        const dx = (bx - ax) / d,
          dz = (bz - az) / d;
        const [lx, lz] = left(dx, dz);
        const n = Math.floor((d - 24) / every);
        for (let k = 0; k < n; k++) {
          const key = Math.round(ax * 13 + az * 7) * 31 + k * 2 + (side > 0 ? 0 : 1);
          const t = 12 + (k + 0.2 + 0.6 * hash(key, 1)) * ((d - 24) / n);
          const h = hash(key, 3);
          const kind = h < 0.4 ? "tea" : h < 0.6 ? "fruit" : h < 0.75 ? "snack" : "rank";
          // behind the walkers: a tea stall's bench reaches toward the road,
          // and a rank of rickshaws parks along the building line.
          const setback = road.width / 2 + (kind === "tea" ? 3.1 : 2.8);
          const x = ax + dx * t + lx * side * setback,
            z = az + dz * t + lz * side * setback;
          // a stall facing the road: its +z points back across the kerb.
          const nx = -lx * side,
            nz = -lz * side;
          // keep the whole footprint off buildings and away from bus stop crowds.
          const long = kind === "rank" ? 4.5 : 1.2;
          const corners = [
            [x + dx * long, z + dz * long],
            [x - dx * long, z - dz * long],
            [x - nx * 0.7, z - nz * 0.7],
          ];
          if (corners.some(([u, v]) => inside(u, v))) continue;
          if (stops.some((s) => (s.wx - x) ** 2 + (s.wz - z) ** 2 < 100)) continue;
          sites.push({ id: sites.length, kind, x, z, nx, nz, dx: dx * side, dz: dz * side, rank: hash(key, 5), main, walked: walked + t });
        }
        walked += d;
      }
    }
  }
  return sites;
}

// -------------------------------------------------------------- drawing

const RANK = 3;

export function createStreetLife(scene, sites, capacity = 160) {
  const group = new T.Object3D();
  group.name = "dhaka-street-life";
  const body = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.72, metalness: 0.03, side: T.DoubleSide });
  const meshes = {};
  function batch(name, geometry, n) {
    const mesh = new T.InstancedMesh(geometry, body, n);
    mesh.name = "life-" + name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    meshes[name] = mesh;
    return mesh;
  }
  batch("tea", teaStall(1), capacity);
  batch("fruit", fruitCart(2), capacity);
  batch("snack", snackCart(3), capacity);
  const ranks = rickshawPalettes.map((p, i) => batch("rank" + i, parkedRickshaw(p, i + 41), capacity * 2));
  scene.add(group);
  // a static layout: only rewrite instances when the focus or setting moves.
  const cell = 64,
    cells = new Map();
  for (const site of sites) {
    const k = Math.floor(site.x / cell) * 4096 + Math.floor(site.z / cell);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(site);
  }
  const m = new T.Matrix4();
  let lastX = Infinity,
    lastZ = Infinity,
    lastLevel = -1,
    lastHidden = null,
    shown = 0;
  function put(mesh, x, z, dx, dz) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    // +z of the model faces (dx, dz).
    m.makeRotationY(Math.atan2(dx, dz)).setPosition(x, 0.15, z);
    mesh.setMatrixAt(mesh.count++, m);
  }
  function update(focus, budget, hidden = false) {
    const level = budget.stalls;
    if (hidden === lastHidden && level === lastLevel && (focus.x - lastX) ** 2 + (focus.z - lastZ) ** 2 < 100) return shown;
    lastX = focus.x;
    lastZ = focus.z;
    lastLevel = level;
    lastHidden = hidden;
    for (const mesh of Object.values(meshes)) mesh.count = 0;
    shown = 0;
    if (!hidden) {
      const reach = budget.radius * 1.15,
        r = Math.ceil(reach / cell);
      const u = Math.floor(focus.x / cell),
        v = Math.floor(focus.z / cell);
      for (let a = u - r; a <= u + r; a++)
        for (let b = v - r; b <= v + r; b++)
          for (const s of cells.get(a * 4096 + b) ?? []) {
            if (s.rank >= level / SITES_PER_100M) continue;
            if ((s.x - focus.x) ** 2 + (s.z - focus.z) ** 2 > reach * reach) continue;
            shown++;
            if (s.kind !== "rank") {
              put(meshes[s.kind], s.x, s.z, s.nx, s.nz);
              continue;
            }
            // a line of parked rickshaws nose to tail along the building line.
            const n = 2 + Math.floor(hash(s.id, 9) * (RANK - 1));
            for (let i = 0; i < n; i++) {
              const along = (i - (n - 1) / 2) * 2.9;
              const mesh = ranks[Math.floor(hash(s.id, 20 + i) * ranks.length)];
              put(mesh, s.x + s.dx * along, s.z + s.dz * along, s.dx, s.dz);
            }
          }
    }
    for (const mesh of Object.values(meshes)) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
    return shown;
  }
  return {
    update,
    meshes,
    get shown() {
      return shown;
    },
    dispose() {
      scene.remove(group);
      for (const mesh of Object.values(meshes)) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      body.dispose();
    },
  };
}
