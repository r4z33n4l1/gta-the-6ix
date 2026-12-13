// dhaka street traffic: pedal rickshaws, cng auto rickshaws and local buses.
// every model is procedural, flat shaded and vertex coloured, so each kind and
// livery costs one instanced draw. the street poses come from traffic-flow.js.
// local axes: +z ahead, +x to the vehicle's left (the kerb side when driving on
// the left), y up from the road. lengths are in metres.
import * as T from "./three.js";

const TAU = Math.PI * 2;
const ux = new T.Vector3(1, 0, 0),
  uy = new T.Vector3(0, 1, 0);

// a stable 0..1 value from an integer, so a vehicle keeps its kind and paint.
export function hash(n, salt = 0) {
  let h = Math.imul((n | 0) ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    return hash(s, seed);
  };
}

// a regular polygon in the xy plane facing +z, for discs, lamps and painted art.
function disc(radius, segments = 12, start = 0) {
  const positions = [];
  for (let i = 0; i < segments; i++) {
    const a = start + (i / segments) * TAU,
      b = start + ((i + 1) / segments) * TAU;
    positions.push(0, 0, 0, Math.cos(a) * radius, Math.sin(a) * radius, 0, Math.cos(b) * radius, Math.sin(b) * radius, 0);
  }
  return flat(positions);
}

function flat(positions) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

// collect coloured parts, then merge them into one non-indexed geometry.
export function kit() {
  const parts = [];
  const m = new T.Matrix4(),
    r = new T.Matrix4(),
    q = new T.Quaternion(),
    a = new T.Vector3(),
    b = new T.Vector3();
  const colour = new T.Color();
  function put(geometry, hex, [x = 0, y = 0, z = 0] = [], [rx = 0, ry = 0, rz = 0] = [], scale) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    m.makeTranslation(x, y, z);
    if (ry) m.multiply(r.makeRotationY(ry));
    if (rx) m.multiply(r.makeRotationX(rx));
    if (rz) m.multiply(r.makeRotationZ(rz));
    if (scale) m.multiply(r.makeScale(...scale));
    g.applyMatrix4(m);
    return paint(g, hex);
  }
  function paint(g, hex) {
    colour.set(hex);
    const n = g.attributes.position.count,
      c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([colour.r, colour.g, colour.b], i * 3);
    g.setAttribute("color", new T.Float32BufferAttribute(c, 3));
    parts.push(g);
    return g;
  }
  const box = (w, h, d, hex, at, rot) => put(new T.BoxGeometry(w, h, d), hex, at, rot);
  // a box whose top face is narrowed, for cowls, seats and tapered panels.
  function taper(w, h, d, top, hex, at, rot, deep = top) {
    const g = new T.BoxGeometry(w, h, d);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++)
      if (p.getY(i) > 0) {
        p.setX(i, p.getX(i) * top);
        p.setZ(i, p.getZ(i) * deep);
      }
    g.computeVertexNormals();
    return put(g, hex, at, rot);
  }
  // a square or round bar between two points.
  function rod(from, to, thick, hex, sides = 4) {
    a.set(...from);
    b.set(...to).sub(a);
    const length = b.length();
    const g = new T.CylinderGeometry(thick, thick, length, sides, 1);
    g.translate(0, length / 2, 0);
    q.setFromUnitVectors(uy, b.normalize());
    g.applyMatrix4(m.makeRotationFromQuaternion(q));
    g.translate(a.x, a.y, a.z);
    return put(g, hex);
  }
  // a flat shape on a plane facing +z (front) or -z (back).
  function decal(geometry, hex, [x, y, z], back = false, spin = 0, scale) {
    return put(geometry, hex, [x, y, z], [0, back ? Math.PI : 0, spin], scale);
  }
  const cylinder = (rt, rb, h, seg, hex, at, rot, open = false, start = 0, length = TAU) =>
    put(new T.CylinderGeometry(rt, rb, h, seg, 1, open, start, length), hex, at, rot);
  const ball = (radius, hex, at, scale, w = 7, h = 5) => put(new T.SphereGeometry(radius, w, h), hex, at, [], scale);
  const ring = (radius, tube, hex, at, rot, radial = 4, tubular = 16, arc = TAU) =>
    put(new T.TorusGeometry(radius, tube, radial, tubular, arc), hex, at, rot);
  return {
    put,
    paint,
    box,
    taper,
    rod,
    decal,
    cylinder,
    ball,
    ring,
    build() {
      const merged = T.mergeGeometries(parts);
      for (const g of parts) g.dispose();
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      return merged;
    },
  };
}

// ---------------------------------------------------------------- wheels

// a spoked bicycle wheel, centred on its axle, which runs along x.
export function spokedWheel(radius = 0.34) {
  const k = kit();
  k.ring(radius - 0.026, 0.03, 0x1b1b1d, [0, 0, 0], [0, Math.PI / 2, 0], 4, 18);
  k.ring(radius - 0.062, 0.011, 0xd5d8dc, [0, 0, 0], [0, Math.PI / 2, 0], 3, 18);
  k.cylinder(0.042, 0.042, 0.13, 8, 0xb9bcc2, [0, 0, 0], [0, 0, Math.PI / 2]);
  const length = radius - 0.075;
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * TAU,
      side = i % 2 ? 0.024 : -0.024;
    k.rod(
      [side * 1.4, 0, 0],
      [side * 0.4, Math.cos(angle) * length, Math.sin(angle) * length],
      0.0045,
      0xcfd2d6,
      3,
    );
  }
  // a pair of plastic streamers clipped to the spokes, as riders like to add.
  for (const [angle, hex] of [
    [0.4, 0xf03c8c],
    [0.4 + Math.PI, 0x2ec4b6],
  ])
    k.box(0.012, 0.05, 0.022, hex, [0, Math.cos(angle) * radius * 0.55, Math.sin(angle) * radius * 0.55], [angle, 0, 0]);
  return k.build();
}

// a small solid wheel with a painted rim and lug nuts that show it turning.
export function solidWheel(radius, width, rim, nuts = 5) {
  const k = kit();
  k.cylinder(radius, radius, width, 16, 0x1c1c1e, [0, 0, 0], [0, 0, Math.PI / 2]);
  k.cylinder(radius * 0.86, radius * 0.86, width + 0.004, 16, 0x2a2a2d, [0, 0, 0], [0, 0, Math.PI / 2]);
  for (const side of [-1, 1]) {
    k.cylinder(radius * 0.58, radius * 0.6, 0.02, 12, rim, [side * (width / 2 + 0.004), 0, 0], [0, 0, Math.PI / 2]);
    k.cylinder(radius * 0.2, radius * 0.22, 0.03, 8, 0x8f949a, [side * (width / 2 + 0.012), 0, 0], [0, 0, Math.PI / 2]);
    for (let i = 0; i < nuts; i++) {
      const a = (i / nuts) * TAU;
      k.box(0.03, radius * 0.07, radius * 0.07, 0xe0e2e5, [
        side * (width / 2 + 0.018),
        Math.cos(a) * radius * 0.36,
        Math.sin(a) * radius * 0.36,
      ]);
    }
  }
  return k.build();
}

// ------------------------------------------------------------- rickshaws

export const rickshawPalettes = [
  { frame: 0x13897f, hood: [0xe8287c, 0x14a3a0, 0xf6c312, 0x5a2ca0], seat: 0xd7263d, art: 0x4cb6e8, shirt: 0xf2efe6, trim: 0xf6c312 },
  { frame: 0xc4232c, hood: [0x1f9d55, 0xf4ecd6, 0xd62d3a, 0xf28c1b], seat: 0x1f9d55, art: 0xf7d23e, shirt: 0x3d78c4, trim: 0x22a35b },
  { frame: 0x2546a8, hood: [0xf28c1b, 0xee4a96, 0x2546a8, 0xf3e7c7], seat: 0xf28c1b, art: 0x8fe0b8, shirt: 0xe7d4a8, trim: 0xee4a96 },
  { frame: 0x6a2a9c, hood: [0x9bd13a, 0xd7263d, 0xf6c312, 0x6a2a9c], seat: 0xf06aa8, art: 0xf5ead0, shirt: 0x8a3b2d, trim: 0x9bd13a },
];

const skin = 0x8a5a3c,
  hair = 0x1a1412,
  steel = 0xc3c7cc,
  rubber = 0x1b1b1d;

// the painted plate behind the passenger: a sun-flower, two birds and stars,
// laid in thin layers that face backwards. original, simple folk motifs.
function rearArt(k, palette, [x, y, z], w, h, seed) {
  const random = seeded(seed);
  k.box(w + 0.04, h + 0.04, 0.025, palette.frame, [x, y, z + 0.01]);
  k.decal(new T.PlaneGeometry(w, h), palette.art, [x, y, z - 0.004], true);
  // a scalloped border.
  for (let i = 0; i < 9; i++) {
    const u = x - w / 2 + (w * (i + 0.5)) / 9;
    k.decal(disc(w / 22, 6, Math.PI / 2), palette.hood[i % 4], [u, y + h / 2 - w / 30, z - 0.008], true);
    k.decal(disc(w / 22, 6, -Math.PI / 2), palette.hood[(i + 2) % 4], [u, y - h / 2 + w / 30, z - 0.008], true);
  }
  // the flower: petals around a sun.
  const r = h * 0.23;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    k.decal(disc(r * 0.36, 7), i % 2 ? palette.hood[0] : palette.hood[2], [x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85, z - 0.012], true, 0, [1, 1.35, 1]);
  }
  k.decal(disc(r * 0.62, 12), 0xf7b21d, [x, y, z - 0.016], true);
  k.decal(disc(r * 0.34, 10), 0xd2321f, [x, y, z - 0.02], true);
  // two birds facing the flower: teardrop body, wing and a fanned tail.
  for (const side of [-1, 1]) {
    const bx = x + side * w * 0.33,
      by = y - h * 0.06;
    k.decal(disc(h * 0.11, 9), palette.hood[1], [bx, by, z - 0.012], true, 0, [1.5, 1, 1]);
    k.decal(disc(h * 0.055, 6), palette.hood[3], [bx - side * h * 0.16, by + h * 0.07, z - 0.014], true);
    k.decal(flat([0, 0, 0, side * h * 0.12, h * 0.22, 0, side * h * 0.2, h * 0.05, 0]), palette.hood[2], [bx, by, z - 0.016], true);
    for (let f = 0; f < 3; f++) {
      const spread = (f - 1) * 0.35;
      k.decal(
        flat([0, 0, 0, side * h * 0.24, h * (0.08 + spread * 0.4), 0, side * h * 0.22, h * (-0.02 + spread * 0.4), 0]),
        palette.hood[(f + 1) % 4],
        [bx + side * h * 0.12, by, z - 0.013],
        true,
      );
    }
    k.decal(disc(h * 0.018, 5), 0x111111, [bx - side * h * 0.21, by + h * 0.09, z - 0.018], true);
  }
  for (let i = 0; i < 6; i++)
    k.decal(disc(h * 0.03, 5, random()), 0xffffff, [x + (random() - 0.5) * w * 0.85, y + (random() - 0.2) * h * 0.4, z - 0.01], true);
}

// the folding pram hood, built rib by rib on an ellipse across the bench.
function hood(k, palette) {
  const cy = 1.13,
    cz = -0.5,
    ry = 0.82,
    rz = 0.55,
    half = 0.57,
    start = 0.86,
    end = 3.05,
    ribs = 7;
  const at = (phi, grow = 1) => [cy + ry * grow * Math.sin(phi), cz + rz * grow * Math.cos(phi)];
  const panels = [];
  for (let i = 0; i < ribs; i++) {
    const p0 = start + ((end - start) * i) / ribs,
      p1 = start + ((end - start) * (i + 1)) / ribs;
    const [y0, z0] = at(p0),
      [y1, z1] = at(p1);
    // three strips across the width, a little domed toward the middle.
    for (let s = 0; s < 4; s++) {
      const xa = -half + (2 * half * s) / 4,
        xb = -half + (2 * half * (s + 1)) / 4;
      const lift = (x) => 1 + 0.06 * (1 - (x / half) ** 2);
      const ya = (y) => cy + (y - cy) * lift(xa),
        yb = (y) => cy + (y - cy) * lift(xb);
      const za = (z) => cz + (z - cz) * lift(xa),
        zb = (z) => cz + (z - cz) * lift(xb);
      panels.push(
        [
          xa, ya(y0), za(z0), xb, yb(y0), zb(z0), xb, yb(y1), zb(z1),
          xa, ya(y0), za(z0), xb, yb(y1), zb(z1), xa, ya(y1), za(z1),
        ],
        palette.hood[(i + (s === 1 || s === 2 ? 0 : 2)) % 4],
      );
    }
  }
  for (let i = 0; i < panels.length; i += 2) k.paint(flat(panels[i]), panels[i + 1]);
  // side fans: alternating wedges from the hinge to the hood edge.
  for (const side of [-1, 1]) {
    const x = side * half * 1.005;
    for (let i = 0; i < ribs; i++) {
      const p0 = start + ((end - start) * i) / ribs,
        p1 = start + ((end - start) * (i + 1)) / ribs;
      const [y0, z0] = at(p0),
        [y1, z1] = at(p1);
      k.paint(flat([x, cy - 0.08, cz, x, y0, z0, x, y1, z1]), i % 2 ? palette.hood[1] : palette.hood[3]);
    }
    // the hinge boss and folding struts.
    k.cylinder(0.05, 0.05, 0.04, 8, steel, [x + side * 0.02, cy - 0.08, cz], [0, 0, Math.PI / 2]);
    const [fy, fz] = at(start);
    k.rod([x + side * 0.01, cy - 0.08, cz], [x + side * 0.01, fy, fz], 0.012, steel);
    k.rod([x + side * 0.01, cy - 0.08, cz], [x + side * 0.01, 0.92, -0.9], 0.014, 0x2a2a2a);
  }
  // ribs, then the fringe and tassels that hang from the front edge.
  for (let i = 0; i <= ribs; i += 1) {
    const [y, z] = at(start + ((end - start) * i) / ribs, 1.01);
    k.rod([-half - 0.01, y, z], [half + 0.01, y, z], 0.011, i % 2 ? palette.trim : steel);
  }
  const [fy, fz] = at(start, 1.01);
  for (let i = 0; i < 16; i++) {
    const x = -half + ((i + 0.5) * 2 * half) / 16;
    k.paint(flat([x - 0.035, fy, fz, x + 0.035, fy, fz, x, fy - 0.075, fz + 0.012]), palette.hood[i % 4]);
    k.paint(flat([x + 0.035, fy, fz, x - 0.035, fy, fz, x, fy - 0.075, fz + 0.012]), palette.hood[i % 4]);
  }
  for (const side of [-1, 1]) {
    k.rod([side * half, fy, fz], [side * half, fy - 0.22, fz + 0.02], 0.006, 0xffffff, 3);
    k.ball(0.035, palette.hood[0], [side * half, fy - 0.24, fz + 0.02], [1, 1.6, 1], 5, 4);
  }
  // diamond patches on the back of the hood, facing outwards.
  for (const [phi, x, hex] of [
    [2.35, 0, palette.trim],
    [2.6, -0.3, palette.hood[0]],
    [2.6, 0.3, palette.hood[0]],
    [2.15, -0.34, 0xffffff],
    [2.15, 0.34, 0xffffff],
  ]) {
    const [y, z] = at(phi, 1.075);
    const ny = Math.sin(phi) / ry,
      nz = Math.cos(phi) / rz;
    k.put(disc(0.085, 4, Math.PI / 4), hex, [x, y, z], [Math.atan2(-ny, nz), 0, 0]);
  }
}

// the rider sits on the saddle with his hands on the bars. the legs and crank are
// separate instances that turn with the wheels.
function rider(k, palette) {
  k.taper(0.36, 0.2, 0.26, 1.15, 0x1f4d63, [0, 1.06, 0.53]); // lungi at the hip
  k.taper(0.32, 0.48, 0.2, 1.12, palette.shirt, [0, 1.36, 0.6], [0.32, 0, 0]);
  k.box(0.12, 0.08, 0.1, skin, [0, 1.63, 0.69], [0.3, 0, 0]);
  k.ball(0.115, skin, [0, 1.73, 0.73], [0.92, 1.05, 1]);
  k.ball(0.118, hair, [0, 1.77, 0.715], [0.95, 0.8, 1]);
  k.ring(0.112, 0.022, 0xd9493f, [0, 1.76, 0.73], [Math.PI / 2 - 0.15, 0, 0], 3, 10); // gamcha
  for (const side of [-1, 1]) {
    k.rod([side * 0.17, 1.54, 0.66], [side * 0.22, 1.36, 0.8], 0.045, palette.shirt, 5);
    k.rod([side * 0.22, 1.36, 0.8], [side * 0.3, 1.2, 0.93], 0.036, skin, 5);
  }
}

// legs pivot at the hip. the shin reaches down toward the pedal.
export function riderLeg() {
  const k = kit();
  k.rod([0, 0, 0], [0, -0.28, 0.17], 0.065, 0x1f4d63, 5);
  k.rod([0, -0.28, 0.17], [0, -0.56, -0.12], 0.045, skin, 5);
  k.ball(0.05, skin, [0, -0.28, 0.17], undefined, 5, 4);
  k.box(0.07, 0.03, 0.16, 0x6b3b22, [0, -0.6, -0.1]);
  return k.build();
}

export function crank() {
  const k = kit();
  k.cylinder(0.11, 0.11, 0.012, 14, 0x9a9ea4, [-0.07, 0, 0], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    k.box(0.016, 0.025, 0.025, 0x55585c, [-0.07, Math.cos(a) * 0.115, Math.sin(a) * 0.115], [a, 0, 0]);
  }
  k.cylinder(0.02, 0.02, 0.24, 6, steel, [0, 0, 0], [0, 0, Math.PI / 2]);
  for (const side of [-1, 1]) {
    k.box(0.02, 0.17, 0.03, steel, [side * 0.11, side * 0.085, 0]);
    k.box(0.1, 0.025, 0.06, rubber, [side * 0.16, side * 0.17, 0]);
  }
  return k.build();
}

export const rickshawGeometry = {
  radius: 0.34,
  front: 1.02,
  rear: -0.62,
  track: 0.5,
  hip: [0.11, 1.0, 0.52],
  crank: [0, 0.38, 0.32],
};

export function rickshaw(palette, seed = 1) {
  const k = kit();
  const { radius: R, front, rear, track } = rickshawGeometry;
  const random = seeded(seed);
  // steering head, fork and handlebars.
  k.rod([0, 0.92, 0.96], [0, 1.18, 0.93], 0.028, palette.frame, 6);
  for (const side of [-1, 1]) k.rod([side * 0.05, 0.94, 0.97], [side * 0.05, R, front], 0.016, palette.frame, 5);
  k.rod([-0.32, 1.19, 0.9], [0.32, 1.19, 0.9], 0.014, steel, 5);
  k.rod([0, 1.18, 0.93], [0, 1.19, 0.9], 0.016, steel, 5);
  for (const side of [-1, 1]) {
    k.cylinder(0.022, 0.022, 0.1, 6, palette.hood[0], [side * 0.3, 1.19, 0.9], [0, 0, Math.PI / 2]);
    // ribbons on the grips.
    k.box(0.01, 0.14, 0.03, palette.hood[(side + 3) % 4], [side * 0.34, 1.12, 0.9], [0.2, 0, 0]);
  }
  k.ring(0.035, 0.008, steel, [0.16, 1.2, 0.9], [0, Math.PI / 2, 0], 3, 8); // bell
  k.ball(0.03, 0xf2f2f2, [0.16, 1.22, 0.9], [1, 0.6, 1], 6, 3);
  // the lantern bracket on the fork.
  k.box(0.09, 0.1, 0.07, 0x2d2d2d, [0, 0.9, 1.06]);
  // front mudguard over the wheel.
  k.ring(R + 0.03, 0.022, palette.frame, [0, R, front], [0, Math.PI / 2, 0.15], 3, 10, 2.1);
  // main frame: down tube, top tube, seat post and the long chassis beam.
  k.rod([0, 0.92, 0.96], rickshawGeometry.crank, 0.026, palette.frame, 6);
  k.rod([0, 1.0, 0.95], [0, 0.98, 0.55], 0.022, palette.frame, 6);
  k.rod([0, 0.98, 0.55], rickshawGeometry.crank, 0.024, palette.frame, 6);
  k.rod(rickshawGeometry.crank, [0, 0.47, -0.3], 0.03, palette.frame, 6);
  k.rod([-0.06, 0.38, 0.32], [-track + 0.06, R, rear], 0.008, 0x2b2b2b, 3); // chain
  k.cylinder(0.07, 0.07, 0.012, 10, 0x9a9ea4, [-track + 0.06, R, rear], [0, 0, Math.PI / 2]);
  // the rider's saddle on two springs.
  k.taper(0.2, 0.07, 0.24, 0.8, 0x2a1d18, [0, 1.03, 0.53], [0, 0, 0], 0.9);
  for (const side of [-1, 1]) k.cylinder(0.018, 0.018, 0.06, 5, steel, [side * 0.06, 0.98, 0.47]);
  // rear axle box, springs and carriage floor.
  k.box(2 * track - 0.12, 0.06, 0.08, 0x2b2b2b, [0, R, rear]);
  for (const side of [-1, 1]) {
    k.box(0.05, 0.04, 0.5, 0x3a3a3a, [side * 0.38, 0.47, rear + 0.05], [0.04, 0, 0]);
    // rear mudguards.
    k.ring(R + 0.03, 0.03, palette.frame, [side * track, R, rear], [0, Math.PI / 2, 0], 3, 10, Math.PI);
  }
  k.box(1.0, 0.04, 0.42, 0x8a5a33, [0, 0.52, -0.1]); // footboard
  for (let i = 0; i < 4; i++) k.box(1.0, 0.006, 0.02, 0x5e3b20, [0, 0.543, -0.27 + i * 0.11]);
  k.box(1.04, 0.035, 0.05, palette.trim, [0, 0.53, 0.12]);
  // the bench, backrest and the painted carriage box under them.
  const sides = 0.52;
  k.box(1.04, 0.34, 0.5, palette.frame, [0, 0.72, -0.6]);
  k.box(1.06, 0.03, 0.52, palette.trim, [0, 0.89, -0.6]);
  k.taper(1.02, 0.12, 0.5, 0.97, palette.seat, [0, 0.96, -0.6], [0, 0, 0], 0.92);
  k.taper(1.0, 0.44, 0.12, 0.96, palette.seat, [0, 1.2, -0.86], [-0.14, 0, 0], 1);
  for (let i = 0; i < 4; i++) k.box(0.01, 0.38, 0.125, 0x000000 | (palette.seat & 0xfefefe) >> 1, [-0.375 + i * 0.25, 1.2, -0.856], [-0.14, 0, 0]);
  // tin side panels with chrome rails and dot rows.
  for (const side of [-1, 1]) {
    k.box(0.02, 0.3, 0.52, palette.hood[2], [side * sides, 0.72, -0.6]);
    k.rod([side * (sides + 0.02), 0.98, -0.88], [side * (sides + 0.02), 0.98, -0.34], 0.012, steel, 5);
    k.rod([side * (sides + 0.02), 0.98, -0.34], [side * (sides + 0.02), 0.82, -0.3], 0.012, steel, 5);
    for (let i = 0; i < 5; i++)
      k.put(disc(0.025, 6), palette.hood[i % 2 ? 0 : 3], [side * (sides + 0.011), 0.72, -0.8 + i * 0.1], [0, (side * Math.PI) / 2, 0]);
    // a side view of the front of the carriage box, painted with a leaf.
    k.put(disc(0.07, 3, Math.PI / 2), palette.hood[1], [side * (sides + 0.012), 0.66, -0.5], [0, (side * Math.PI) / 2, 0], [1, 1.6, 1]);
  }
  k.put(disc(0.08, 8), palette.trim, [0, 0.72, -0.346]);
  k.put(disc(0.045, 8), palette.hood[0], [0, 0.72, -0.342]);
  rearArt(k, palette, [0, 0.63, -0.9], 0.8, 0.42, seed * 7 + 3);
  // red reflectors and the brass lantern housing are in front of the lamps.
  for (const side of [-1, 1]) k.box(0.075, 0.05, 0.02, 0x3a0a0a, [side * 0.33, 0.45, -0.915]);
  hood(k, palette);
  rider(k, palette);
  // a little cloth bag hanging from the saddle frame.
  k.box(0.14, 0.18, 0.06, palette.hood[Math.floor(random() * 4)], [0.12, 0.88, 0.45], [0.1, 0, 0.1]);
  return k.build();
}

// ------------------------------------------------------- cng auto rickshaws

export const cngPalettes = [
  { body: 0x1f8a3b, dark: 0x135d27, trim: 0xf3d23a, roof: 0x1b7a34 },
  { body: 0x2f9e44, dark: 0x1a6b2c, trim: 0xf1f1ea, roof: 0x24863a },
];

export const cngGeometry = { radius: 0.21, front: 0.98, rear: -0.78, track: 0.58 };

export function cng(palette) {
  const k = kit();
  const { body, dark, trim, roof } = palette;
  const { radius: R, front, rear } = cngGeometry;
  // chassis and floor.
  k.box(1.22, 0.08, 2.3, 0x262626, [0, 0.36, -0.1]);
  k.box(1.24, 0.05, 2.0, dark, [0, 0.43, -0.2]);
  // the nose: cowl, apron, bumper and the single front headlamp.
  k.taper(0.96, 0.62, 0.44, 0.84, body, [0, 0.74, 1.11], [0, 0, 0], 0.7);
  k.taper(0.7, 0.3, 0.2, 0.9, body, [0, 0.55, 1.34], [-0.2, 0, 0], 0.6);
  k.box(1.08, 0.08, 0.08, 0xc9ccd1, [0, 0.44, 1.38]);
  for (const side of [-1, 1]) k.box(0.06, 0.12, 0.06, 0xc9ccd1, [side * 0.46, 0.5, 1.34]);
  k.cylinder(0.11, 0.12, 0.08, 12, 0xc9ccd1, [0, 0.92, 1.33], [Math.PI / 2, 0, 0]);
  k.box(0.98, 0.04, 0.05, trim, [0, 1.03, 1.18]);
  // stripe down the nose and a blank number plate.
  k.box(0.08, 0.5, 0.01, trim, [0, 0.72, 1.335], [-0.18, 0, 0]);
  k.box(0.36, 0.13, 0.012, 0xf4f4ef, [0, 0.58, 1.43], [-0.2, 0, 0]);
  k.box(0.33, 0.012, 0.014, 0x1f8a3b, [0, 0.62, 1.432], [-0.2, 0, 0]);
  // front mudguard over the wheel, then the fork shroud.
  k.ring(R + 0.05, 0.05, body, [0, R, front], [0, Math.PI / 2, 0.25], 3, 10, 2.2);
  k.box(0.14, 0.3, 0.12, dark, [0, 0.42, front + 0.02]);
  // windscreen frame and glass, wiper and mirrors.
  k.box(1.14, 0.04, 0.05, 0x2a2a2a, [0, 1.02, 0.98]);
  k.box(1.14, 0.04, 0.05, 0x2a2a2a, [0, 1.56, 0.92]);
  for (const side of [-1, 1]) k.rod([side * 0.57, 1.02, 0.98], [side * 0.55, 1.6, 0.91], 0.022, body, 5);
  k.put(new T.BoxGeometry(1.08, 0.54, 0.012), 0x2b4550, [0, 1.29, 0.955], [-0.12, 0, 0]);
  k.rod([0.1, 1.06, 0.97], [-0.18, 1.32, 0.94], 0.006, 0x111111, 3);
  for (const side of [-1, 1]) {
    k.rod([side * 0.56, 1.35, 0.92], [side * 0.74, 1.45, 0.98], 0.008, 0x222222, 3);
    k.box(0.04, 0.1, 0.14, 0x222222, [side * 0.76, 1.47, 0.98], [0, side * 0.3, 0]);
  }
  // the rounded canvas roof with a darker rim.
  k.put(new T.CylinderGeometry(0.66, 0.66, 2.22, 12, 1, false, Math.PI / 2, Math.PI), roof, [0, 1.62, -0.18], [Math.PI / 2, 0, 0], [1, 1, 0.26]);
  k.box(1.34, 0.06, 2.24, dark, [0, 1.62, -0.18]);
  // rear body: engine bay, rear panel, tail lamp housings and the spare wheel.
  k.box(1.28, 0.62, 0.9, body, [0, 0.76, -0.9]);
  k.box(1.28, 0.6, 0.06, body, [0, 1.3, -1.32]);
  k.box(1.3, 0.05, 0.92, trim, [0, 1.06, -0.9]);
  k.box(1.25, 0.2, 0.05, dark, [0, 0.52, -1.36]);
  for (const side of [-1, 1]) k.box(0.18, 0.12, 0.04, 0x2a2a2a, [side * 0.5, 0.78, -1.355]);
  k.cylinder(0.22, 0.22, 0.12, 14, 0x1c1c1e, [0, 1.0, -1.42], [Math.PI / 2, 0, 0]);
  k.cylinder(0.13, 0.13, 0.13, 10, 0xc9ccd1, [0, 1.0, -1.42], [Math.PI / 2, 0, 0]);
  k.cylinder(0.24, 0.24, 0.02, 14, trim, [0, 1.0, -1.49], [Math.PI / 2, 0, 0]);
  k.box(0.32, 0.12, 0.012, 0xf4f4ef, [0, 0.62, -1.39]);
  // a painted chevron band across the back.
  for (let i = 0; i < 6; i++)
    k.decal(flat([0, 0, 0, 0.1, 0.06, 0, 0.1, -0.06, 0]), i % 2 ? 0xd7263d : trim, [-0.48 + i * 0.19, 1.3, -1.355], true);
  // the steel grille doors and rails, along both sides.
  for (const side of [-1, 1]) {
    const x = side * 0.645;
    for (const y of [0.5, 0.95, 1.24, 1.56]) k.box(0.03, 0.03, 1.32, 0x2f5b3a, [x, y, 0.2]);
    for (let i = 0; i <= 12; i++) k.box(0.022, 1.08, 0.022, 0x3d6b48, [x, 1.04, -0.45 + i * 0.108]);
    k.box(0.02, 0.2, 1.3, body, [x - side * 0.01, 0.58, 0.2]);
    k.box(0.022, 0.04, 2.2, trim, [x - side * 0.008, 0.68, -0.2]);
    // rear quarter panel with a small round window.
    k.box(0.04, 0.6, 0.42, body, [x, 1.3, -1.08]);
    k.put(disc(0.09, 10), 0x2b4550, [x + side * 0.022, 1.36, -1.08], [0, (side * Math.PI) / 2, 0]);
    k.ring(R + 0.03, 0.04, dark, [side * cngGeometry.track, R, rear], [0, Math.PI / 2, 0], 3, 10, Math.PI);
  }
  // the driver, bench and handlebars.
  k.box(0.46, 0.08, 0.36, 0x2a1d18, [0, 0.84, 0.48]);
  k.taper(0.34, 0.46, 0.22, 1.12, 0xe8e2d2, [0, 1.12, 0.5], [0.15, 0, 0]);
  k.ball(0.11, skin, [0, 1.47, 0.56], [0.92, 1.05, 1]);
  k.ball(0.113, hair, [0, 1.51, 0.545], [0.95, 0.8, 1]);
  k.rod([-0.3, 1.02, 0.84], [0.3, 1.02, 0.84], 0.014, 0x2a2a2a, 5);
  for (const side of [-1, 1]) k.rod([side * 0.17, 1.28, 0.55], [side * 0.29, 1.03, 0.82], 0.035, skin, 5);
  k.box(1.14, 0.12, 0.44, 0x3b2a24, [0, 0.76, -0.42]);
  k.box(1.14, 0.42, 0.1, 0x3b2a24, [0, 1.02, -0.66], [-0.1, 0, 0]);
  return k.build();
}

// ------------------------------------------------------------ local buses

export const busLiveries = [
  { body: 0xefe6cf, stripes: [0xc8312b, 0x1d7a4c], roof: 0xf7f4ec, skirt: 0x1f4d35 },
  { body: 0x4fa3d9, stripes: [0xf2c230, 0xe0612a], roof: 0xeef3f6, skirt: 0x1d2c52 },
  { body: 0xb8262b, stripes: [0xf4f1ea, 0x1f8f8a], roof: 0xf2efe8, skirt: 0x5a1418 },
];

export const busGeometry = { radius: 0.48, front: 2.55, rear: -1.95, track: 1.0, length: 8.4, width: 2.38 };

export function bus(livery, seed = 1) {
  const k = kit();
  const random = seeded(seed);
  const { body, stripes, roof, skirt } = livery;
  const L = busGeometry.length / 2,
    W = busGeometry.width / 2;
  const arches = [busGeometry.rear, busGeometry.front];
  // lower body in segments that leave the wheel arches open.
  const cuts = [-L, arches[0] - 0.62, arches[0] + 0.62, arches[1] - 0.62, arches[1] + 0.62, L];
  for (let i = 0; i < cuts.length - 1; i++) {
    const z0 = cuts[i],
      z1 = cuts[i + 1],
      arch = i % 2 === 1;
    const y0 = arch ? 1.02 : 0.42;
    k.box(2 * W, 1.47 - y0, z1 - z0, body, [0, (y0 + 1.47) / 2, (z0 + z1) / 2]);
    if (!arch) k.box(2 * W + 0.02, 0.17, z1 - z0, skirt, [0, 0.505, (z0 + z1) / 2]);
    else k.box(1.6, 0.6, z1 - z0, 0x161616, [0, 0.72, (z0 + z1) / 2]);
  }
  for (const z of arches) for (const side of [-1, 1]) k.ring(0.62, 0.035, 0x2a2a2a, [side * (W + 0.005), 0.5, z], [0, Math.PI / 2, 0], 3, 10, Math.PI);
  // livery bands with an original sweep toward the rear on each side.
  for (const side of [-1, 1]) {
    const x = side * (W + 0.006);
    k.box(0.012, 0.13, 2 * L, stripes[0], [x, 1.08, 0]);
    k.box(0.012, 0.06, 2 * L, stripes[1], [x, 1.25, 0]);
    k.box(0.012, 0.05, 2 * L, stripes[1], [x, 1.43, 0]);
    for (let i = 0; i < 3; i++) {
      const z = -L + 0.2 + i * 0.38;
      k.put(
        flat([0, 0, 0, 0, 0.42, 0.45, 0, 0.42, 0.65, 0, 0, 0, 0, 0.42, 0.65, 0, 0, 0.2]),
        i % 2 ? stripes[0] : stripes[1],
        [x + side * 0.002, 0.62, z],
        [0, 0, 0],
      );
    }
    // dents, scuffs and patched panels that every hard-working bus collects.
    for (let i = 0; i < 6; i++) {
      const z = -L + 0.6 + random() * (2 * L - 1.2);
      if (arches.some((a) => Math.abs(z - a) < 0.75)) continue;
      k.put(disc(0.09 + random() * 0.12, 6, random()), random() > 0.5 ? 0x8b7f6e : 0x6c6458, [x + side * 0.004, 0.7 + random() * 0.6, z], [0, (side * Math.PI) / 2, 0], [1, 0.6, 1]);
    }
  }
  // window band: pillars, panes, open windows with passengers inside.
  const panes = 7,
    first = -L + 0.35,
    span = (3.0 - first) / panes;
  k.box(2 * W - 0.7, 0.95, 2 * L - 0.1, 0x20262a, [0, 1.95, 0]);
  for (const side of [-1, 1]) {
    const x = side * W;
    for (let i = 0; i <= panes; i++) k.box(0.06, 0.98, 0.12, body, [x, 1.95, first + i * span]);
    for (let i = 0; i < panes; i++) {
      const z = first + (i + 0.5) * span;
      const open = random() < 0.4;
      // the doorways on the kerb side replace two panes.
      if (side === 1 && i === 3) continue;
      if (open) {
        k.box(0.02, 0.4, span - 0.14, 0x3a4a52, [x - side * 0.01, 2.2, z]);
        const lean = (random() - 0.5) * 0.3;
        k.box(0.02, 0.84, span - 0.14, 0x0e1214, [x - side * 0.34, 1.95, z]);
        k.ball(0.11, skin, [x - side * 0.2, 1.98, z + lean], [0.92, 1.05, 1]);
        k.ball(0.113, hair, [x - side * 0.2, 2.02, z + lean], [0.95, 0.8, 1]);
        k.box(0.2, 0.3, 0.36, [0xe8e2d2, 0x4a6fa5, 0xc0563b][Math.floor(random() * 3)], [x - side * 0.22, 1.74, z + lean]);
      } else k.box(0.02, 0.84, span - 0.14, 0x34474f, [x + side * 0.005, 1.95, z]);
    }
    k.box(0.03, 0.06, 2 * L, 0xbfc3c7, [x + side * 0.01, 1.5, 0]);
    // glass behind the last pillar at each end, and the driver's window.
    for (const [z0, z1] of [
      [-L + 0.02, first],
      [first + panes * span, L - 0.02],
    ])
      k.box(0.02, 0.84, z1 - z0, 0x34474f, [x + side * 0.005, 1.95, (z0 + z1) / 2]);
  }
  // doorways on the kerb side (+x), with steps and handrails.
  // one between the axles and one ahead of the front wheel, beside the driver.
  for (const [z, wide] of [
    [first + 3.5 * span, span],
    [3.64, 0.78],
  ]) {
    k.box(0.05, 1.95, wide - 0.1, 0x121416, [W, 1.42, z]);
    k.box(0.3, 0.06, wide - 0.15, 0x777b80, [W - 0.12, 0.62, z]);
    for (const e of [-1, 1]) k.rod([W + 0.03, 0.75, z + e * (wide / 2 - 0.08)], [W + 0.03, 2.25, z + e * (wide / 2 - 0.08)], 0.016, 0xd5d8dc, 5);
  }
  // roof, rounded eaves, a rack and a few bundles riding on top.
  k.box(2 * W - 0.18, 0.4, 2 * L - 0.1, roof, [0, 2.62, 0]);
  for (const side of [-1, 1]) k.cylinder(0.17, 0.17, 2 * L - 0.1, 8, roof, [side * (W - 0.1), 2.48, 0], [Math.PI / 2, 0, 0]);
  k.box(2 * W - 0.4, 0.06, 1.1, 0xbfc3c7, [0, 2.84, -0.4]);
  for (const side of [-1, 1]) k.rod([side * (W - 0.25), 2.95, -3.2], [side * (W - 0.25), 2.95, 1.6], 0.025, 0x55585c, 5);
  for (let i = 0; i < 3; i++)
    k.box(0.5 + random() * 0.4, 0.25 + random() * 0.15, 0.6, [0x2e6fbf, 0xd9a441, 0x8a3b2d, 0x3d9e5c][i], [(random() - 0.5) * 1.1, 2.95, -2.6 + i * 1.3], [0, random() - 0.5, 0]);
  // the front: split windscreen, destination board, grille, lamps and bumper.
  const front = L + 0.005;
  k.box(2 * W, 1.0, 0.04, body, [0, 0.95, front - 0.02]);
  k.box(2 * W - 0.15, 0.82, 0.03, 0x2d434c, [0, 1.95, front]);
  k.box(0.06, 0.86, 0.05, body, [0, 1.95, front + 0.01]);
  k.box(2 * W - 0.2, 0.24, 0.04, 0x141414, [0, 2.57, front + 0.01]);
  for (let i = 0; i < 9; i++) k.box(0.12, 0.08 + (i % 3) * 0.03, 0.01, 0xf3b23a, [-0.72 + i * 0.18, 2.57, front + 0.035]);
  k.box(1.1, 0.34, 0.04, 0x2b2b2b, [0, 0.86, front + 0.01]);
  for (let i = 0; i < 5; i++) k.box(1.02, 0.025, 0.02, 0xbfc3c7, [0, 0.74 + i * 0.06, front + 0.035]);
  for (const side of [-1, 1]) {
    k.box(0.46, 0.22, 0.04, 0xd5d8dc, [side * 0.82, 0.96, front + 0.01]);
    k.rod([side * W, 2.3, L - 0.2], [side * (W + 0.35), 2.2, L + 0.15], 0.02, 0x222222, 4);
    k.box(0.05, 0.36, 0.2, 0x1a1a1a, [side * (W + 0.36), 2.0, L + 0.16]);
    k.rod([side * 0.05, 1.56, front + 0.03], [side * 0.62, 1.66, front + 0.03], 0.01, 0x111111, 3);
    // livery chevrons on the nose.
    k.decal(flat([0, 0, 0, -side * 0.7, 0.18, 0, -side * 0.7, 0.3, 0]), stripes[0], [side * 1.12, 1.18, front + 0.025]);
  }
  k.box(2 * W + 0.06, 0.18, 0.12, 0x2b2b2b, [0, 0.5, L + 0.04], [0, 0, (random() - 0.5) * 0.03]);
  k.box(0.46, 0.15, 0.015, 0xf4f4ef, [0, 0.52, L + 0.105]);
  // the back: rear window, engine grille, lamp clusters and painted flowers.
  const back = -L - 0.005;
  k.box(2 * W, 2.15, 0.04, body, [0, 1.48, back + 0.02]);
  k.box(1.7, 0.6, 0.03, 0x2d434c, [0, 2.08, back]);
  k.box(1.3, 0.36, 0.03, 0x2b2b2b, [0, 0.9, back]);
  for (let i = 0; i < 4; i++) k.box(1.2, 0.03, 0.02, 0x5a5e63, [0, 0.78 + i * 0.08, back - 0.02]);
  for (const side of [-1, 1]) {
    k.box(0.2, 0.5, 0.04, 0x2a2a2a, [side * 1.02, 1.1, back - 0.01]);
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * TAU;
      k.decal(disc(0.07, 6), stripes[p % 2], [side * 0.82 + Math.cos(a) * 0.1, 1.5 + Math.sin(a) * 0.1, back - 0.01], true);
    }
    k.decal(disc(0.06, 8), 0xf7b21d, [side * 0.82, 1.5, back - 0.014], true);
  }
  k.box(0.9, 0.06, 0.01, stripes[0], [0, 1.5, back - 0.006]);
  k.box(0.9, 0.04, 0.01, stripes[1], [0, 1.6, back - 0.006]);
  k.box(2 * W + 0.04, 0.18, 0.1, 0x2b2b2b, [0, 0.5, -L - 0.03]);
  k.box(0.46, 0.15, 0.015, 0xf4f4ef, [0, 0.52, -L - 0.085]);
  return k.build();
}

// ---------------------------------------------------- the traffic adapter

const spec = (length, width, front, back, spill, extra = {}) => ({
  length,
  width,
  shadow: [(width + 0.9) / 3.05, 1, (length + 1.1) / 6.1],
  front,
  back,
  spill,
  ...extra,
});

export const kinds = {
  rickshaw: spec(2.72, 1.16, [[0, 0.9, 1.105]], [[0.33, 0.45, -0.927], [-0.33, 0.45, -0.927]], false, { mass: 0.22, top: 4.4 }),
  cng: spec(2.98, 1.34, [[0, 0.92, 1.38]], [[0.5, 0.78, -1.386], [-0.5, 0.78, -1.386]], true, { mass: 0.42, top: 10.5 }),
  bus: spec(8.46, 2.4, [[0.95, 0.96, 4.245], [-0.95, 0.96, 4.245]], [[1.02, 1.0, -4.245], [-1.02, 1.0, -4.245]], true, { mass: 6.5, top: 11 }),
};

// the share of each kind on the street. private cars use the shared car models.
export function pick(id, cars = true) {
  const h = hash(id, 17);
  if (h < 0.42) return "rickshaw";
  if (h < 0.72) return "cng";
  if (h < 0.85) return "bus";
  return cars ? "car" : "cng";
}

// createFleet is called by deck/traffic.js with its batch and add helpers.
// batch(geometry, material, count) makes a hidden instanced mesh, and
// add(mesh, tint, x, y, z, pitch, scale) places one instance in car space.
export function createFleet({ batch, add, capacity = 32, cars = 0 }) {
  const body = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.66, metalness: 0.04, side: T.DoubleSide });
  const metal = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0.35 });
  const lamp = new T.MeshBasicMaterial({ toneMapped: false });
  const rickshaws = rickshawPalettes.map((p, i) => batch(rickshaw(p, i + 1), body, capacity));
  const legs = batch(riderLeg(), body, capacity * 2);
  const cranks = batch(crank(), metal, capacity);
  const spokes = batch(spokedWheel(rickshawGeometry.radius), metal, capacity * 3);
  const autos = cngPalettes.map((p) => batch(cng(p), body, capacity));
  const small = batch(solidWheel(cngGeometry.radius, 0.12, 0xc9ccd1), metal, capacity * 3);
  const buses = busLiveries.map((l, i) => batch(bus(l, i + 11), body, capacity));
  const large = batch(solidWheel(busGeometry.radius, 0.3, 0xd8dbe0, 8), metal, capacity * 4);
  const fronts = batch(disc(1, 10), lamp, capacity * 6);
  const backs = batch(new T.PlaneGeometry(1, 1).rotateY(Math.PI), lamp, capacity * 6);
  const amber = new T.Color(0xffa50d),
    dim = new T.Color(0x4a2a06),
    reflector = new T.Color();
  // give each street pose its kind, footprint and pace. traffic-flow.js reads
  // free as the desired speed and may read halfLength for spacing.
  function assign(c) {
    if (c.kind) return c.kind;
    c.kind = pick(c.id ?? 0, cars > 0);
    const k = kinds[c.kind];
    if (k) {
      c.halfLength = k.length / 2;
      c.halfWidth = k.width / 2;
      c.mass = k.mass;
      if (c.free != null) c.free = Math.min(c.free, k.top * (0.82 + 0.18 * hash(c.id ?? 0, 5)));
    }
    return c.kind;
  }
  function size(c) {
    const k = kinds[assign(c)];
    return k && [k.length / 2, k.width / 2, k.mass];
  }
  function lamps(k, frontTint, backTint, lights, scale) {
    for (const [x, y, z] of k.front) add(fronts, frontTint, x, y, z, 0, scale[0]);
    for (const [x, y, z] of k.back) add(backs, backTint, x, y, z, 0, scale[1]);
  }
  // draw one street pose, already placed in obj by traffic.js. returns the
  // kind's spec for the shared shadow and night glow, or null for a car.
  function draw(c, { seconds = 0, lights = 0, frontColor, backColor }) {
    const kind = assign(c);
    const k = kinds[kind];
    if (!k) return null;
    const variant = hash(c.id ?? 0, 29);
    const blink = c.indicator && seconds % 0.82 < 0.41;
    if (kind === "rickshaw") {
      const { radius: R, front, rear, track, hip, crank: axle } = rickshawGeometry;
      add(rickshaws[Math.floor(variant * rickshaws.length)], null, 0, 0, 0);
      const roll = (c.s ?? 0) / R;
      const pedal = roll * 0.62;
      add(spokes, null, 0, R, front, roll);
      add(spokes, null, track, R, rear, roll);
      add(spokes, null, -track, R, rear, roll);
      add(cranks, null, axle[0], axle[1], axle[2], pedal);
      for (const side of [-1, 1]) add(legs, null, side * hip[0], hip[1], hip[2], side * 0.24 * Math.sin(pedal) + 0.05);
      // an oil lantern at the front and two reflectors behind.
      reflector.copy(backColor).multiplyScalar(0.55 + 0.45 * lights);
      lamps(k, frontColor, reflector, lights, [0.04, 0.06]);
    } else if (kind === "cng") {
      const { radius: R, front, rear, track } = cngGeometry;
      add(autos[Math.floor(variant * autos.length)], null, 0, 0, 0);
      const roll = (c.s ?? 0) / R;
      add(small, null, 0, R, front, roll);
      add(small, null, track, R, rear, roll);
      add(small, null, -track, R, rear, roll);
      lamps(k, frontColor, backColor, lights, [0.095, 0.1]);
      if (c.indicator) add(fronts, blink ? amber : dim, -c.indicator * 0.42, 1.03, 1.26, 0, 0.035);
    } else {
      const { radius: R, front, rear, track } = busGeometry;
      add(buses[Math.floor(variant * buses.length)], null, 0, 0, 0);
      const roll = (c.s ?? 0) / R;
      for (const z of [front, rear]) for (const side of [-1, 1]) add(large, null, side * track, R, z, roll);
      lamps(k, frontColor, backColor, lights, [0.09, 0.16]);
      if (c.indicator)
        for (const z of [4.245, -4.245])
          (z > 0 ? add(fronts, blink ? amber : dim, -c.indicator * 1.12, 0.96, z, 0, 0.06) : add(backs, blink ? amber : dim, -c.indicator * 1.02, 1.28, z, 0, 0.12));
    }
    return k;
  }
  return { assign, size, draw, kinds };
}
