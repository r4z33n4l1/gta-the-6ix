// dhaka's overhead lines: concrete utility poles at the kerb, each carrying a
// bundle of power, phone and cable tv lines that sag to the next pole, the odd
// coil of spare cable hanging off a pole, a transformer on some, and service
// drops looping into the buildings. the poles are instanced; every wire of a
// tile is one geometry of thin crossed ribbons, so a tile costs three draws. everything is
// drawn from seeded numbers per pole, so a rebuilt tile is identical.
import * as T from "./three.js";

const POLE_HEIGHT = 9.2;
// the lowest wire's attachment height and the spread of a bundle above it.
const LOW = 6.9,
  SPREAD = 1.5;

// a deterministic draw from a pole's position.
function stream(x, z) {
  let s = (Math.floor(x * 13.7) * 73856093) ^ (Math.floor(z * 7.9) * 19349663);
  return () => {
    s = (s ^ (s << 13)) | 0;
    s = (s ^ (s >>> 17)) | 0;
    s = (s ^ (s << 5)) | 0;
    return ((s >>> 0) % 100000) / 100000;
  };
}

// a pole: a tapered square concrete shaft, two cross arms with insulators,
// vertex-painted, standing on its base, facing +x across the street.
function poleGeometry() {
  const parts = [];
  const paint = (g, hex) => {
    const c = new T.Color(hex);
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    g.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(name)) g.deleteAttribute(name);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  paint(new T.CylinderGeometry(0.1, 0.16, POLE_HEIGHT, 4, 1).rotateY(Math.PI / 4).translate(0, POLE_HEIGHT / 2, 0), 0xa8a49b);
  // a darker, grimy foot where the street splashes it.
  paint(new T.CylinderGeometry(0.17, 0.17, 1.1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.55, 0), 0x6f6a62);
  for (const y of [LOW + 0.05, LOW + SPREAD * 0.75]) {
    paint(new T.BoxGeometry(1.5, 0.1, 0.1).translate(0, y, 0), 0x55534f);
    for (const x of [-0.6, -0.2, 0.2, 0.6]) paint(new T.CylinderGeometry(0.035, 0.045, 0.16, 5).translate(x, y + 0.13, 0), 0xd9d6cc);
  }
  // the meter and junction boxes strapped to the shaft.
  paint(new T.BoxGeometry(0.34, 0.5, 0.18).translate(0, 3.1, 0.16), 0x7c8187);
  paint(new T.BoxGeometry(0.26, 0.36, 0.14).translate(0, 4.0, -0.14), 0x3c4a3f);
  return T.mergeGeometries(parts);
}

// a pole-mounted transformer: a grey tank with fins on a platform.
function transformerGeometry() {
  const tank = new T.CylinderGeometry(0.38, 0.38, 1.05, 10).translate(0, 0.52, 0);
  const deck = new T.BoxGeometry(1.25, 0.08, 0.7).translate(0, -0.04, 0);
  for (const g of [tank, deck]) g.deleteAttribute("uv");
  return T.mergeGeometries([tank, deck]).translate(0, 5.1, 0.55);
}

export function wireMaterials() {
  return {
    pole: new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, metalness: 0 }),
    transformer: new T.MeshStandardMaterial({ color: 0x7d8288, roughness: 0.55, metalness: 0.45 }),
    // the lines read as a dark tangle against the sky; fog fades them with distance.
    wire: new T.MeshBasicMaterial({ color: 0x17181a, side: T.DoubleSide }),
  };
}

export const wireShapes = () => ({ pole: poleGeometry(), transformer: transformerGeometry() });

// one sagging wire from a to b ([x, y, z]) as line segments pushed into out.
function sag(out, a, b, drop, steps) {
  let px = a[0],
    py = a[1],
    pz = a[2];
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const x = a[0] + (b[0] - a[0]) * t,
      z = a[2] + (b[2] - a[2]) * t,
      y = a[1] + (b[1] - a[1]) * t - drop * 4 * t * (1 - t);
    out.push(px, py, pz, x, y, z);
    px = x;
    py = y;
    pz = z;
  }
}

// a loop of spare cable hanging off a pole: a drooping ring of segments.
function coil(out, x, y, z, ux, uz, r) {
  const n = 9;
  let prev = null;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2;
    const p = [x + ux * (0.25 + Math.sin(a) * r), y - r - Math.cos(a) * r * 1.3, z + uz * (0.25 + Math.sin(a) * r)];
    if (prev) out.push(...prev, ...p);
    prev = p;
  }
}

// a run of poles ([x, z, x, z, ...], world metres) and its service drops
// ([pole index, x, y, z]): pole placements and wire segments.
export function dressRun(points, drops, out) {
  const n = points.length / 2;
  const at = (i) => [points[2 * i], points[2 * i + 1]];
  const along = (i) => {
    const [x0, z0] = at(Math.max(0, i - 1)),
      [x1, z1] = at(Math.min(n - 1, i + 1));
    const d = Math.hypot(x1 - x0, z1 - z0) || 1;
    return [(x1 - x0) / d, (z1 - z0) / d];
  };
  const bundles = [];
  for (let i = 0; i < n; i++) {
    const [x, z] = at(i);
    const random = stream(x, z);
    const [dx, dz] = along(i);
    // the cross arm stands across the run.
    out.poles.push([x, z, Math.atan2(dz, -dx) + Math.PI / 2]);
    if (random() < 0.12) out.transformers.push([x, z, Math.atan2(dz, -dx) + Math.PI / 2]);
    // where each wire of the bundle hangs on this pole: across the arm and up it.
    const count = 5 + Math.floor(random() * 5);
    const slots = [];
    for (let k = 0; k < count; k++) {
      const across = (random() - 0.5) * 1.3,
        up = LOW + random() * SPREAD;
      slots.push([x - dz * across, up, z + dx * across]);
    }
    bundles.push(slots);
    if (random() < 0.3) coil(out.lines, x, LOW - 0.2 - random() * 1.4, z, -dz, dx, 0.25 + random() * 0.3);
  }
  for (let i = 0; i + 1 < n; i++) {
    const a = bundles[i],
      b = bundles[i + 1];
    const length = Math.hypot(points[2 * i + 2] - points[2 * i], points[2 * i + 3] - points[2 * i + 1]);
    if (length > 60) continue;
    const random = stream(points[2 * i] + 0.5, points[2 * i + 1]);
    const steps = Math.max(4, Math.min(9, Math.round(length / 5)));
    const count = Math.min(a.length, b.length);
    for (let k = 0; k < count; k++) {
      // most lines sag a little; a few slack ones droop well below the bundle.
      const slack = random() < 0.18 ? 0.9 + random() * 1.6 : 0.25 + random() * 0.45;
      sag(out.lines, a[k], b[(k + (random() < 0.2 ? 1 : 0)) % b.length], slack + length * 0.006, steps);
    }
  }
  for (const [i, x, y, z] of drops) {
    if (i >= n) continue;
    const from = bundles[i][0];
    const random = stream(x, z + 0.25);
    const strands = 1 + Math.floor(random() * 3);
    for (let k = 0; k < strands; k++)
      sag(out.lines, from, [x + (random() - 0.5) * 0.4, y + (random() - 0.5) * 0.3, z + (random() - 0.5) * 0.4], 0.3 + random() * 0.5, 5);
  }
}

// the three draws of a tile from its dressRun output.
export function wireMeshes(out, shapes, materials) {
  const meshes = [];
  const o = new T.Object3D();
  for (const [key, list] of [
    ["pole", out.poles],
    ["transformer", out.transformers],
  ]) {
    if (!list.length) continue;
    const mesh = new T.InstancedMesh(shapes[key], materials[key], list.length);
    list.forEach(([x, z, angle], i) => {
      o.position.set(x, 0, z);
      o.rotation.set(0, angle, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    // thin poles cast little shadow worth a second pass over every tile.
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    meshes.push(mesh);
  }
  if (out.lines.length) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(ribbons(out.lines), 3));
    geometry.computeBoundingSphere();
    const lines = new T.Mesh(geometry, materials.wire);
    lines.matrixAutoUpdate = false;
    lines.userData.wires = true;
    meshes.push(lines);
  }
  return meshes;
}

// each segment (six floats) as two crossed quads WIDTH wide: one flat, one upright,
// so a wire reads from the street below and from across it.
const WIDTH = 0.035;
export function ribbons(segments) {
  const out = new Float32Array((segments.length / 6) * 36);
  let o = 0;
  for (let i = 0; i < segments.length; i += 6) {
    const ax = segments[i],
      ay = segments[i + 1],
      az = segments[i + 2],
      bx = segments[i + 3],
      by = segments[i + 4],
      bz = segments[i + 5];
    const dx = bx - ax,
      dz = bz - az,
      d = Math.hypot(dx, dz) || 1;
    const sx = (-dz / d) * WIDTH * 0.5,
      sz = (dx / d) * WIDTH * 0.5,
      h = WIDTH * 0.5;
    for (const [ox, oy, oz] of [
      [sx, 0, sz],
      [0, h, 0],
    ]) {
      out.set([ax - ox, ay - oy, az - oz, bx - ox, by - oy, bz - oz, bx + ox, by + oy, bz + oz], o);
      out.set([ax - ox, ay - oy, az - oz, bx + ox, by + oy, bz + oz, ax + ox, ay + oy, az + oz], o + 9);
      o += 18;
    }
  }
  return out;
}

export const emptyRun = () => ({ poles: [], transformers: [], lines: [] });
