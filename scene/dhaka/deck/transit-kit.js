import * as T from "./three.js";

// shared helpers for dhaka's metro, buses and expressway: merged flat-coloured
// geometry built from primitives in metres, and canvas signs. nothing here is
// copied art; signs are plain type on the line or route colour.

const scratch = new T.Matrix4();
const rotation = new T.Matrix4();

export function place(x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0) {
  const m = new T.Matrix4().makeTranslation(x, y, z);
  if (yaw) m.multiply(rotation.makeRotationY(yaw));
  if (pitch) m.multiply(rotation.makeRotationX(pitch));
  if (roll) m.multiply(rotation.makeRotationZ(roll));
  return m;
}

// a bucket of coloured triangles merged into one buffer geometry.
export class Builder {
  constructor() {
    this.position = [];
    this.normal = [];
    this.color = [];
    this.uv = [];
  }
  get empty() {
    return !this.position.length;
  }
  add(geometry, color, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) g.applyMatrix4(matrix);
    const c = new T.Color(color);
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal"),
      uv = g.getAttribute("uv");
    for (let i = 0; i < p.count; i++) {
      this.position.push(p.getX(i), p.getY(i), p.getZ(i));
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      this.color.push(c.r, c.g, c.b);
      this.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    if (g !== geometry) g.dispose();
    geometry.dispose();
    return this;
  }
  // a box of w × h × d whose base sits at the matrix origin.
  box(color, w, h, d, matrix) {
    scratch.makeTranslation(0, h / 2, 0);
    const m = matrix ? matrix.clone().multiply(scratch) : scratch.clone();
    return this.add(new T.BoxGeometry(w, h, d), color, m);
  }
  cylinder(color, r, h, matrix, sides = 10) {
    scratch.makeTranslation(0, h / 2, 0);
    const m = matrix ? matrix.clone().multiply(scratch) : scratch.clone();
    return this.add(new T.CylinderGeometry(r, r, h, sides), color, m);
  }
  // a quad from four corners, wound counter-clockwise seen from the front.
  quad(color, a, b, c, d, uv = [0, 0, 1, 0, 1, 1, 0, 1]) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map((v) => v / l);
    const k = new T.Color(color);
    const corners = [a, b, c, a, c, d];
    const uvs = [0, 1, 2, 0, 2, 3];
    for (let i = 0; i < 6; i++) {
      this.position.push(...corners[i]);
      this.normal.push(...n);
      this.color.push(k.r, k.g, k.b);
      this.uv.push(uv[uvs[i] * 2], uv[uvs[i] * 2 + 1]);
    }
    return this;
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.position, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.normal, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.color, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
  mesh(material) {
    const mesh = new T.Mesh(this.geometry(), material);
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

export const flat = (options = {}) => new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04, ...options });

// a polyline sampled by distance along it: { x, z, dx, dz } at s metres.
export function path(points) {
  const spans = [0];
  for (let i = 1; i < points.length; i++)
    spans.push(spans[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = spans.at(-1);
  function at(s) {
    s = Math.max(0, Math.min(length, s));
    let lo = 0,
      hi = spans.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (spans[m] < s) lo = m;
      else hi = m;
    }
    const [x, z] = points[lo],
      [u, v] = points[hi];
    const w = spans[hi] - spans[lo] || 1;
    const dx = (u - x) / w,
      dz = (v - z) / w,
      t = s - spans[lo];
    return { x: x + dx * t, z: z + dz * t, dx, dz };
  }
  // the distance along the path closest to a point, and how far off it is.
  function project(x, z) {
    let best = { d: Infinity, s: 0 };
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1],
        [bx, bz] = points[i];
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
      const d = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
      if (d < best.d) best = { d, s: spans[i - 1] + t * Math.sqrt(l2) };
    }
    return best;
  }
  return { points, spans, length, at, project };
}

// the yaw that turns a model's +z axis along a direction (dx, dz).
export const yawOf = (dx, dz) => Math.atan2(dx, dz);

// a sign face: the line colour band with english over bengali.
export function signTexture({ en, bn, colour = "#0b6b3a", ink = "#ffffff", badge, width = 1024, height = 256 }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d");
  c.fillStyle = colour;
  c.fillRect(0, 0, width, height);
  c.strokeStyle = ink;
  c.lineWidth = 6;
  c.strokeRect(8, 8, width - 16, height - 16);
  let left = 40;
  if (badge) {
    const r = height * 0.32;
    c.fillStyle = ink;
    c.beginPath();
    c.arc(40 + r, height / 2, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = colour;
    c.font = `bold ${Math.round(r * 0.8)}px system-ui, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(badge, 40 + r, height / 2 + 2, r * 1.7);
    left = 80 + r * 2;
  }
  c.fillStyle = ink;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.font = `bold ${Math.round(height * 0.3)}px system-ui, sans-serif`;
  c.fillText(en, left, height * 0.46, width - left - 30);
  if (bn) {
    c.font = `600 ${Math.round(height * 0.27)}px 'Dhaka Bangla', system-ui, sans-serif`;
    c.fillText(bn, left, height * 0.84, width - left - 30);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// a flat sign plane facing +z in its local frame.
export function signPlane(map, w, h) {
  const material = new T.MeshBasicMaterial({ map, toneMapped: false });
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), material);
  mesh.userData.dispose = () => {
    map.dispose();
    material.dispose();
    mesh.geometry.dispose();
  };
  return mesh;
}

// dispose every geometry, material and texture under a group.
export function release(group) {
  group.removeFromParent();
  group.traverse((o) => {
    if (o.userData.dispose) return o.userData.dispose();
    o.geometry?.dispose();
    if (o.material && !o.material.userData?.shared) {
      o.material.map?.dispose();
      o.material.dispose();
    }
  });
}

// a deterministic hash in [0, 1).
export function noise(n, salt = 0) {
  let h = (Math.imul(n | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
