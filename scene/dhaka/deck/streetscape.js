// dhaka's street furniture for the district, instanced from
// deck/streetscape.json (scene/dhaka/streetscape.py writes it at bake time):
// steel median fences, yellow pedestrian guard rails near gulshan 1 and 2, the
// lake park's promenade rail, corner bollards, median-nose delineators, a
// traffic police box at each circle, shrubs and canna on the medians and the
// pond bank, the foot overbridges osm maps, and the utility poles with their
// cable bundles and service drops (wires.js). the medians themselves, their
// kerbs and hedges are baked into the district model; collision for all of it
// is in district.json. original primitives only: no lettering or brand art.
import * as T from "./three.js";
import { canvasMap } from "./surfaces.js";
import { dressRun, emptyRun, wireMaterials, wireMeshes, wireShapes } from "./wires.js";

// world metres: x south, z west, y up. tiles let far furniture switch off.
const TILE = 400;
const NEAR = 300;
// a built tile this far past its reach gives its meshes back; it rebuilds the same.
const KEEP = 260;
// poles per piece of a run: each piece joins the tile at its middle, sharing its
// end pole with the next piece so the wires stay continuous.
const PIECE = 6;
const PANEL = 2.0;

// kind: [colour, height, base y, panel?]. the median fence stands on the kerb.
export const RAILS = {
  median: [0x9ea4a8, 1.05, 0.29, true],
  guard: [0xe0b11c, 0.95, 0.145, true],
  promenade: [0xe4e7ea, 1.0, 0.0, false],
};
const SHRUB_GREENS = [0x8fb36a, 0xa3c27a, 0x7ea35c, 0xb4cf8a];
const HEDGE_GREENS = [0x9cbf78, 0x8db06a, 0xa8c886];

// foliage drawn on a canvas, no photographs: overlapping leaves in several greens,
// cut out by alpha (a bush's leaf cards) or packed solid (a clipped hedge's face).
function leafTexture(solid, broad = false) {
  return canvasMap(128, 128, (ctx) => {
    ctx.clearRect(0, 0, 128, 128);
    if (solid) {
      ctx.fillStyle = "#2f4a22";
      ctx.fillRect(0, 0, 128, 128);
    }
    const greens = ["#3d6a2a", "#4f7d33", "#5f8f3c", "#6ea046", "#33591f", "#7aa94f"];
    const count = solid ? 900 : broad ? 26 : 420;
    for (let i = 0; i < count; i++) {
      const r1 = seeded(i * 3.1 + (solid ? 7 : broad ? 11 : 3)),
        r2 = seeded(i * 5.7 + 1.3),
        r3 = seeded(i * 9.3 + 2.9);
      let x = r1 * 128,
        y = r2 * 128;
      // a bush is denser at the bottom middle and ragged at the top and sides.
      if (!solid && !broad && Math.hypot((x - 64) / 64, (y - 80) / 70) > 1 - r3 * 0.25) continue;
      ctx.fillStyle = greens[Math.floor(r3 * greens.length)];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(r3 * 6.28);
      ctx.beginPath();
      if (broad) {
        // canna: long broad leaves rising from the base.
        ctx.restore();
        ctx.save();
        const base = 30 + r1 * 68;
        ctx.translate(base, 128);
        ctx.rotate((r2 - 0.5) * 0.9);
        ctx.beginPath();
        ctx.ellipse?.(0, -40 - r3 * 30, 9 + r3 * 5, 40 + r3 * 28, 0, 0, Math.PI * 2);
      } else ctx.ellipse?.(0, 0, solid ? 3.2 : 3.6, solid ? 1.8 : 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });
}

function barsTexture() {
  // vertical bars between a bottom rail, as a cut-out: one panel repeat.
  return canvasMap(64, 64, (ctx) => {
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 8; i++) ctx.fillRect(i * 8 + 3, 0, 2, 64);
    ctx.fillRect(0, 58, 64, 6);
  });
}

// n vertical cards w wide and h tall, crossed about the y axis, standing on y = 0.
function cards(w, h, n) {
  const parts = [];
  for (let k = 0; k < n; k++) parts.push(new T.PlaneGeometry(w, h).translate(0, h / 2, 0).rotateY((k * Math.PI) / n));
  const merged = T.mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

// one metre of clipped hedge 0.62 m deep and 0.72 m tall, its top edges pulled in.
function hedgeBlock() {
  const g = new T.BoxGeometry(1, 0.72, 0.62, 2, 2, 2).translate(0, 0.36, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0.7) p.setZ(i, p.getZ(i) * 0.82);
  }
  g.computeVertexNormals();
  return g;
}

function tileOf(x, z) {
  const i = Math.floor(x / TILE),
    j = Math.floor(z / TILE);
  return [i + "," + j, (i + 0.5) * TILE, (j + 0.5) * TILE];
}

// the instance lists of every tile, from the json: pure, for the tests too.
export function layout(data) {
  const tiles = new Map();
  const at = (x, z) => {
    const [key, u, v] = tileOf(x, z);
    if (!tiles.has(key))
      tiles.set(key, { x: u, z: v, posts: [], rails: [], panels: [], bollards: [], noses: [], shrubs: [], flowers: [], cannas: [], hedges: [], runs: [] });
    return tiles.get(key);
  };
  for (const { kind, points } of data.rails ?? []) {
    const [colour, height, base, panel] = RAILS[kind] ?? RAILS.median;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1],
        [bx, bz] = points[i];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.05) continue;
      const count = Math.max(1, Math.round(length / PANEL));
      const step = length / count;
      const angle = Math.atan2(bz - az, bx - ax);
      for (let k = 0; k < count; k++) {
        const t0 = k / count,
          t1 = (k + 1) / count;
        const x0 = ax + (bx - ax) * t0,
          z0 = az + (bz - az) * t0;
        const mx = ax + (bx - ax) * (t0 + t1) * 0.5,
          mz = az + (bz - az) * (t0 + t1) * 0.5;
        const tile = at(mx, mz);
        tile.posts.push([x0, base, z0, height, colour]);
        tile.rails.push([mx, base + height - 0.03, mz, step, angle, colour]);
        if (kind === "promenade") tile.rails.push([mx, base + height * 0.5, mz, step, angle, colour]);
        if (panel) tile.panels.push([mx, base + 0.08, mz, step, height - 0.12, angle, colour]);
      }
      if (i === points.length - 1) at(bx, bz).posts.push([bx, base, bz, height, colour]);
    }
  }
  for (const [kind, x, z, angle] of data.items ?? []) {
    if (kind === "bollard") at(x, z).bollards.push([x, z]);
    else if (kind === "delineator") at(x, z).noses.push([x, z]);
  }
  // kind 0 a wild bush, 1 a canna clump in flower, 2 a block of clipped hedge
  // (its fifth value the way the median runs).
  for (const [x, y, z, kind, angle, depth] of data.shrubs ?? []) {
    const tile = at(x, z);
    if (kind === 2) {
      tile.hedges.push([x, y, z, angle ?? 0, depth ?? 0.62]);
      continue;
    }
    tile.shrubs.push([x, y, z]);
    if (kind === 1) {
      tile.flowers.push([x, y, z]);
      tile.cannas.push([x, y, z]);
    }
  }
  // utility pole runs, cut into pieces of PIECE poles; drops follow their pole.
  const drops = new Map();
  for (const [run, pole, x, y, z] of data.drops ?? []) {
    if (!drops.has(run)) drops.set(run, []);
    drops.get(run).push([pole, x, y, z]);
  }
  (data.wires ?? []).forEach((points, r) => {
    const n = points.length / 2;
    for (let start = 0; start < n - 1; start += PIECE - 1) {
      const end = Math.min(n, start + PIECE);
      const mid = Math.floor((start + end) / 2);
      const own = (drops.get(r) ?? [])
        .filter(([pole]) => pole >= start && (pole < end - 1 || end === n))
        .map(([pole, ...rest]) => [pole - start, ...rest]);
      at(points[2 * mid], points[2 * mid + 1]).runs.push([points.slice(2 * start, 2 * end), own]);
    }
  });
  return tiles;
}

function seeded(i) {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

function instanced(geometry, material, items, place) {
  const mesh = new T.InstancedMesh(geometry, material, items.length);
  const o = new T.Object3D();
  const colour = new T.Color();
  items.forEach((item, i) => {
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    o.scale.set(1, 1, 1);
    const c = place(o, item, i);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    if (c !== undefined) mesh.setColorAt(i, colour.set(c));
  });
  mesh.computeBoundingSphere?.();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// a geometry whose every vertex carries one colour, for painting merged parts.
function painted(geometry, hex) {
  const c = new T.Color(hex);
  const n = geometry.attributes.position.count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute("color", new T.Float32BufferAttribute(colours, 3));
  return geometry;
}

// the fixed models (police boxes, overbridges) as one mesh per material: a few
// draws for every booth and bridge instead of one for each slab, pier and panel.
function bake(models, group) {
  const parts = new Map();
  for (const model of models) {
    model.updateMatrixWorld(true);
    model.traverse((node) => {
      if (!node.isMesh) return;
      const entry = parts.get(node.material) ?? { geometries: [], cast: false, receive: false };
      entry.geometries.push(node.geometry.clone().applyMatrix4(node.matrixWorld));
      entry.cast ||= node.castShadow;
      entry.receive ||= node.receiveShadow;
      parts.set(node.material, entry);
      node.geometry.dispose();
    });
  }
  const meshes = [];
  for (const [material, { geometries, cast, receive }] of parts) {
    const mesh = new T.Mesh(T.mergeGeometries(geometries), material);
    for (const geometry of geometries) geometry.dispose();
    mesh.name = "dhaka-streetscape-" + (material.name || "fixed");
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

function policeBox(materials) {
  // a white booth with a blue band and a flat canopy on a plinth, about 1.6 m square.
  const g = new T.Group();
  const add = (geometry, material, x, y, z) => {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
  };
  add(new T.BoxGeometry(1.8, 0.25, 1.8), materials.concrete, 0, 0.125, 0);
  add(new T.BoxGeometry(1.5, 2.1, 1.5), materials.white, 0, 1.3, 0);
  add(new T.BoxGeometry(1.52, 0.32, 1.52), materials.blue, 0, 2.05, 0);
  add(new T.BoxGeometry(1.1, 0.8, 0.04), materials.glass, 0, 1.55, 0.76);
  add(new T.BoxGeometry(2.3, 0.12, 2.3), materials.red, 0, 2.45, 0);
  add(new T.CylinderGeometry(0.04, 0.04, 0.9, 6), materials.steel, 0, 2.95, 0);
  add(new T.CylinderGeometry(0, 1.4, 0.55, 8), materials.white, 0, 3.55, 0);
  return g;
}

function overbridge(bridge, materials) {
  // a concrete deck on piers with mesh parapets, and straight stairs to the footpath.
  const g = new T.Group();
  const y = bridge.deck;
  const slab = (ax, az, bx, bz, y0, y1, width, material) => {
    const length = Math.hypot(bx - ax, bz - az);
    const m = new T.Mesh(new T.BoxGeometry(length, 0.55, width), material);
    m.position.set((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2);
    m.rotation.set(0, -Math.atan2(bz - az, bx - ax), Math.atan2(y1 - y0, length));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    for (const side of [-1, 1]) {
      const p = new T.Mesh(new T.PlaneGeometry(length, 1.15), materials.mesh);
      const nx = -(bz - az) / length,
        nz = (bx - ax) / length;
      p.position.set((ax + bx) / 2 + nx * side * width * 0.5, (y0 + y1) / 2 + 0.85, (az + bz) / 2 + nz * side * width * 0.5);
      p.rotation.set(0, -Math.atan2(bz - az, bx - ax), Math.atan2(y1 - y0, length), "YZX");
      g.add(p);
    }
  };
  for (const span of bridge.spans)
    for (let i = 1; i < span.length; i++) {
      const [ax, az] = span[i - 1],
        [bx, bz] = span[i];
      if (Math.hypot(bx - ax, bz - az) < 0.3) continue;
      slab(ax, az, bx, bz, y, y, 2.6, materials.concrete);
    }
  const piers = new Set();
  for (const span of bridge.spans) for (const p of [span[0], span.at(-1)]) piers.add(p.map((v) => v.toFixed(1)).join(","));
  for (const key of piers) {
    const [x, z] = key.split(",").map(Number);
    const pier = new T.Mesh(new T.BoxGeometry(0.7, y, 0.7), materials.concrete);
    pier.position.set(x, y / 2, z);
    pier.castShadow = true;
    g.add(pier);
  }
  for (const [x0, z0, x1, z1] of bridge.stairs) slab(x0, z0, x1, z1, y - 0.1, 0.15, 2.0, materials.stairs);
  return g;
}

export function addStreetscape(scene, url = new URL("streetscape.json", import.meta.url)) {
  const group = new T.Group();
  group.name = "dhaka-streetscape";
  group.matrixAutoUpdate = false;
  scene.add(group);
  const bars = barsTexture();
  const leaves = leafTexture(false);
  const canna = leafTexture(false, true);
  const clipped = leafTexture(true);
  const materials = {
    metal: new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.55 }),
    panel: new T.MeshStandardMaterial({ color: 0xffffff, map: bars, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.5, metalness: 0.5 }),
    leaf: new T.MeshStandardMaterial({ color: 0xffffff, map: leaves, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.92 }),
    canna: new T.MeshStandardMaterial({ color: 0xffffff, map: canna, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.8 }),
    hedge: new T.MeshStandardMaterial({ color: 0xffffff, map: clipped, roughness: 0.97 }),
    flower: new T.MeshStandardMaterial({ color: 0xd8262a, roughness: 0.8, emissive: 0x200000 }),
    // bollards and noses carry their paint in the geometry.
    painted: new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.6, metalness: 0.2 }),
    red: new T.MeshStandardMaterial({ color: 0xc4161c, roughness: 0.6 }),
    white: new T.MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.7 }),
    blue: new T.MeshStandardMaterial({ color: 0x1f4f9c, roughness: 0.6 }),
    glass: new T.MeshStandardMaterial({ color: 0x2a3a44, roughness: 0.2, metalness: 0.3 }),
    steel: new T.MeshStandardMaterial({ color: 0x8a9096, roughness: 0.4, metalness: 0.6 }),
    concrete: new T.MeshStandardMaterial({ color: 0xc9c4b8, roughness: 0.9 }),
    stairs: new T.MeshStandardMaterial({ color: 0xa9a49a, roughness: 0.9 }),
    mesh: new T.MeshStandardMaterial({ color: 0x5f6a63, map: bars, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.6 }),
  };
  const shapes = {
    post: new T.BoxGeometry(0.06, 1, 0.06).translate(0, 0.5, 0),
    rail: new T.BoxGeometry(1, 0.05, 0.05),
    panel: new T.PlaneGeometry(1, 1).translate(0, 0.5, 0),
    // a corner bollard (dark, a yellow band) and a median nose (red, a white band),
    // each body and band one painted geometry: one draw a tile for each.
    bollard: T.mergeGeometries([
      painted(new T.CylinderGeometry(0.1, 0.12, 0.85, 8).translate(0, 0.425, 0), 0x33373b),
      painted(new T.CylinderGeometry(0.105, 0.105, 0.12, 8).translate(0, 0.66, 0), 0xe8c21c),
    ]),
    nose: T.mergeGeometries([
      painted(new T.CylinderGeometry(0.1, 0.12, 0.85, 8).translate(0, 0.425, 0), 0xc4161c),
      painted(new T.CylinderGeometry(0.105, 0.105, 0.12, 8).translate(0, 0.66, 0), 0xf1f1ec),
    ]),
    // four crossed leaf cards: a bush that reads as leaves, not a solid blob.
    shrub: cards(1.05, 0.9, 4),
    cannaLeaves: cards(0.75, 0.95, 3),
    flower: new T.CylinderGeometry(0, 0.07, 0.26, 5).translate(0, 0.85, 0),
    // a clipped hedge block: flat top, squared sides, slightly rounded at the eaves.
    hedge: hedgeBlock(),
  };
  const tiles = [];
  const fixed = [];
  const wired = wireMaterials();
  const poleShapes = wireShapes();
  let disposed = false;

  function buildTile(t) {
    const meshes = [];
    if (t.runs.length) {
      const out = emptyRun();
      for (const [points, drops] of t.runs) dressRun(points, drops, out);
      meshes.push(...wireMeshes(out, poleShapes, wired));
    }
    if (t.posts.length)
      meshes.push(
        instanced(shapes.post, materials.metal, t.posts, (o, [x, y, z, h, c]) => {
          o.position.set(x, y, z);
          o.scale.set(1, h, 1);
          return c;
        }),
      );
    if (t.rails.length)
      meshes.push(
        instanced(shapes.rail, materials.metal, t.rails, (o, [x, y, z, l, a, c]) => {
          o.position.set(x, y, z);
          o.rotation.y = -a;
          o.scale.set(l, 1, 1);
          return c;
        }),
      );
    if (t.panels.length)
      meshes.push(
        instanced(shapes.panel, materials.panel, t.panels, (o, [x, y, z, l, h, a, c]) => {
          o.position.set(x, y, z);
          o.rotation.y = -a;
          o.scale.set(l, h, 1);
          return c;
        }),
      );
    if (t.bollards.length)
      meshes.push(instanced(shapes.bollard, materials.painted, t.bollards, (o, [x, z]) => o.position.set(x, 0.145, z) && undefined));
    if (t.noses.length)
      meshes.push(instanced(shapes.nose, materials.painted, t.noses, (o, [x, z]) => o.position.set(x, 0.3, z) && undefined));
    if (t.shrubs.length)
      meshes.push(
        instanced(shapes.shrub, materials.leaf, t.shrubs, (o, [x, y, z], i) => {
          const r = seeded(x * 7.1 + z * 3.3 + i);
          o.position.set(x, y, z);
          o.rotation.y = r * 6.28;
          o.scale.set(0.8 + r * 0.7, 0.7 + seeded(r * 91) * 0.8, 0.8 + seeded(r * 37) * 0.6);
          return SHRUB_GREENS[Math.floor(r * SHRUB_GREENS.length)];
        }),
      );
    if (t.cannas.length)
      meshes.push(
        instanced(shapes.cannaLeaves, materials.canna, t.cannas, (o, [x, y, z], i) => {
          const r = seeded(x * 3.7 + z * 5.1 + i);
          o.position.set(x, y, z);
          o.rotation.y = r * 6.28;
          o.scale.setScalar(0.85 + r * 0.35);
          return undefined;
        }),
      );
    if (t.hedges.length)
      meshes.push(
        instanced(shapes.hedge, materials.hedge, t.hedges, (o, [x, y, z, a, d], i) => {
          const r = seeded(x * 1.3 + z * 2.9 + i);
          o.position.set(x, y, z);
          o.rotation.y = -a;
          // the bed's depth sets the block's; its height tracks it, clipped low.
          o.scale.set(1.95, Math.min(1, d / 0.5) * (0.85 + r * 0.12), d / 0.62);
          return HEDGE_GREENS[Math.floor(r * HEDGE_GREENS.length)];
        }),
      );
    if (t.flowers.length)
      meshes.push(
        instanced(shapes.flower, materials.flower, t.flowers.flatMap(([x, y, z]) => [0, 1, 2].map((k) => [x + Math.sin(k * 2.1 + x) * 0.22, y, z + Math.cos(k * 2.1 + z) * 0.22])), (o, [x, y, z]) => {
          o.position.set(x, y, z);
          return undefined;
        }),
      );
    for (const mesh of meshes) {
      if (!mesh.userData.wires && !mesh.geometry.attributes.color) {
        mesh.castShadow = mesh.material !== materials.panel;
        mesh.receiveShadow = true;
      }
      mesh.visible = false;
      group.add(mesh);
    }
    t.meshes = meshes;
  }

  // a tile's instanced meshes share their geometry and material; only the
  // instance buffers (and a tile's own wire geometry) are freed.
  function freeTile(t) {
    for (const mesh of t.meshes) {
      group.remove(mesh);
      if (mesh.userData.wires) mesh.geometry.dispose();
      else mesh.dispose();
    }
    t.meshes = null;
  }

  const ready = fetch(url)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then((data) => {
      if (!data || disposed) return data;
      // tiles build when the camera comes near (one a frame), not all at load.
      for (const t of layout(data).values()) {
        t.meshes = null;
        tiles.push(t);
      }
      const models = [];
      for (const [kind, x, z, angle] of data.items ?? []) {
        if (kind !== "policebox") continue;
        const box = policeBox(materials);
        box.position.set(x, 0.145, z);
        box.rotation.y = angle;
        models.push(box);
      }
      for (const bridge of data.bridges ?? []) models.push(overbridge(bridge, materials));
      fixed.push(...bake(models, group));
      return data;
    });

  const eye = new T.Vector3();
  const previous = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, s, camera, ...rest) {
    previous?.call(this, renderer, s, camera, ...rest);
    if (!tiles.length) return;
    eye.setFromMatrixPosition(camera.matrixWorld);
    let built = false;
    for (const t of tiles) {
      const distance = Math.hypot(t.x - eye.x, t.z - eye.z);
      const near = distance < NEAR + TILE * 0.71 && eye.y < 300;
      if (near && !t.meshes && !built) {
        buildTile(t);
        built = true;
      }
      if (!t.meshes) continue;
      if (distance > NEAR + KEEP + TILE * 0.71) {
        freeTile(t);
        continue;
      }
      for (const mesh of t.meshes) mesh.visible = near;
    }
  };

  return {
    group,
    ready,
    dispose() {
      disposed = true;
      scene.onBeforeRender = previous ?? (() => {});
      scene.remove(group);
      for (const t of tiles) if (t.meshes) freeTile(t);
      for (const shape of Object.values(poleShapes)) shape.dispose();
      for (const material of Object.values(wired)) material.dispose();
      for (const mesh of fixed) mesh.geometry.dispose();
      for (const shape of Object.values(shapes)) shape.dispose();
      for (const material of Object.values(materials)) material.dispose();
      bars.dispose();
      leaves.dispose();
      canna.dispose();
      clipped.dispose();
    },
  };
}
