import * as T from "./three.js";
import { KINDS, WATER } from "./water-service.js";

// original low-poly boats for dhaka's water, built from primitives in metres.
// nothing here is copied art, a livery, a logo or a texture. each model's local
// frame has +z toward the bow, +x to port, y up from the waterline.

export const tone = {
  white: "#f1efe9",
  cream: "#e3dccb",
  grey: "#8d9399",
  steel: "#4a5157",
  dark: "#22282d",
  boot: "#2c3236",
  antifoul: "#7a2e25",
  deck: "#b9b2a3",
  teak: "#8a5a35",
  wood: "#6f4a2c",
  tin: "#9aa3a6",
  seat: "#2f5f86",
  orange: "#ef7d2a",
  red: "#c9312a",
  green: "#1f9a4c",
  yellow: "#f2c230",
};

export function at(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
  const m = new T.Matrix4().makeTranslation(x, y, z);
  if (ry) m.multiply(new T.Matrix4().makeRotationY(ry));
  if (rx) m.multiply(new T.Matrix4().makeRotationX(rx));
  if (rz) m.multiply(new T.Matrix4().makeRotationZ(rz));
  return m;
}

// a bucket of flat-coloured, non-indexed parts merged into one geometry.
export class Parts {
  constructor() {
    this.list = [];
  }
  add(geometry, color, matrix) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute("uv");
    if (matrix) g.applyMatrix4(matrix);
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const c = new T.Color(color);
    const n = g.getAttribute("position").count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    this.list.push(g);
    return this;
  }
  box(color, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) {
    return this.add(new T.BoxGeometry(w, h, d), color, at(x, y + h / 2, z, ry, rx, rz));
  }
  post(color, r, h, x, y, z, sides = 6) {
    return this.add(new T.CylinderGeometry(r, r, h, sides), color, at(x, y + h / 2, z));
  }
  // a strut between two points.
  strut(color, a, b, r = 0.04, sides = 5) {
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const length = d.length();
    const g = new T.CylinderGeometry(r, r, length, sides);
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    const m = new T.Matrix4().compose(
      new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2),
      q,
      new T.Vector3(1, 1, 1),
    );
    return this.add(g, color, m);
  }
  merge() {
    if (!this.list.length) return null;
    const g = T.mergeGeometries(this.list);
    for (const part of this.list) part.dispose();
    this.list = [];
    g.computeBoundingSphere();
    return g;
  }
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// a hull lofted through stations from transom (t = 0) to stem (t = 1). each
// station is a half section from the sheer down to the keel, coloured by band.
export function hull(parts, o) {
  const { length, beam, draft, sheer = 0.35, stern = 0, entry = 0.62, transom = 0.9, well = 0, bands } = o;
  const stations = 18;
  const rows = bands.length + 1;
  // half section: [fraction of half beam, height], sheer line first.
  const section = o.section;
  const ring = [];
  for (let k = 0; k <= stations; k++) {
    const t = k / stations;
    const z = -length / 2 + t * length;
    const taper = t < entry ? transom + (1 - transom) * smooth(0, 0.3, t) : Math.cos(((t - entry) / (1 - entry)) * Math.PI * 0.5) ** 0.85;
    const half = Math.max(0.02, (beam / 2) * taper);
    const rise = sheer * smooth(0.55, 1, t) ** 1.4 + stern * smooth(0.4, 0, t) ** 1.4;
    const forefoot = 1 - 0.85 * smooth(0.78, 1, t);
    const pts = section.map(([f, y]) => {
      const top = y > 0.05;
      return [f * half, top ? y + rise : y * forefoot * draft];
    });
    ring.push({ z, pts });
  }
  for (let k = 0; k < stations; k++) {
    const a = ring[k],
      b = ring[k + 1];
    for (let r = 0; r < rows - 1; r++) {
      for (const side of [1, -1]) {
        const p = (s, i) => [side * s.pts[i][0], s.pts[i][1], s.z];
        const quad = [p(a, r), p(b, r), p(b, r + 1), p(a, r + 1)];
        if (side > 0) quad.reverse();
        parts.add(face(quad), bands[r]);
      }
    }
    // the deck between the two sheers, or the floor of an open hull.
    const d = (s, side) => [side * s.pts[well][0], s.pts[well][1] - (well ? 0.3 : 0.02), s.z];
    parts.add(face([d(a, 1), d(b, 1), d(b, -1), d(a, -1)]), o.deck);
  }
  // the transom.
  const s = ring[0];
  const back = [];
  for (let i = 0; i < s.pts.length; i++) back.push([s.pts[i][0], s.pts[i][1], s.z]);
  for (let i = s.pts.length - 1; i >= 0; i--) back.push([-s.pts[i][0], s.pts[i][1], s.z]);
  parts.add(fan(back), bands[0]);
  return ring;
}

// a convex quad as two triangles, facing by winding.
export function face(q) {
  const g = new T.BufferGeometry();
  const [a, b, c, d] = q;
  g.setAttribute("position", new T.Float32BufferAttribute([...a, ...c, ...b, ...a, ...d, ...c], 3));
  g.computeVertexNormals();
  return g;
}
function fan(points) {
  const g = new T.BufferGeometry();
  const out = [];
  for (let i = 1; i + 1 < points.length; i++) out.push(...points[0], ...points[i + 1], ...points[i]);
  g.setAttribute("position", new T.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------- water taxi

// a white fibreglass commuter boat: an open bow, a long cabin with a band of
// tinted windows under a white canopy roof, an open stern, navigation lights.
function waterTaxi(accent) {
  const { length, beam } = KINDS.taxi;
  const solid = new Parts(),
    glass = new Parts(),
    glow = new Parts();
  const F = 0.85;
  hull(solid, {
    length,
    beam,
    draft: 0.55,
    freeboard: F,
    sheer: 0.3,
    deck: tone.deck,
    section: [
      [1, F],
      [1, F - 0.2],
      [0.99, F - 0.42],
      [0.95, 0.1],
      [0.82, -0.18],
      [0.42, -0.8],
      [0, -1],
    ],
    bands: [tone.white, accent, tone.white, tone.boot, tone.boot, tone.boot],
  });
  const cabin = { from: -3.6, to: 3.4, w: beam - 0.5 };
  const L = cabin.to - cabin.from,
    mid = (cabin.to + cabin.from) / 2;
  // the cabin: a white skirt, the window band and a slightly overhanging roof.
  solid.box(tone.white, cabin.w, 0.75, L, 0, F, mid);
  glass.box(tone.dark, cabin.w + 0.04, 0.78, L - 0.3, 0, F + 0.75, mid);
  for (let z = cabin.from + 0.15; z <= cabin.to - 0.1; z += L / 7) solid.box(tone.white, cabin.w + 0.08, 0.78, 0.12, 0, F + 0.75, z);
  solid.box(tone.white, cabin.w + 0.5, 0.14, L + 1.2, 0, F + 1.53, mid + 0.2);
  solid.box(accent, cabin.w + 0.52, 0.06, L + 1.22, 0, F + 1.5, mid + 0.2);
  // a raked windscreen at the cabin's front.
  glass.add(face([
    [cabin.w / 2, F + 0.75, cabin.to],
    [-cabin.w / 2, F + 0.75, cabin.to],
    [-cabin.w / 2 + 0.1, F + 1.53, cabin.to - 0.45],
    [cabin.w / 2 - 0.1, F + 1.53, cabin.to - 0.45],
  ]), tone.dark);
  // the open stern under a canopy on posts, with a bench facing aft.
  solid.box(tone.white, cabin.w + 0.3, 0.08, 2.6, 0, F + 1.62, cabin.from - 1.0);
  for (const x of [1, -1])
    for (const z of [cabin.from - 2.2, cabin.from - 0.2]) solid.post(tone.grey, 0.04, 1.6, (x * (cabin.w + 0.1)) / 2, F, z);
  solid.box(tone.seat, cabin.w - 0.4, 0.42, 0.5, 0, F, cabin.from - 1.9);
  solid.box(tone.seat, cabin.w - 0.4, 0.5, 0.12, 0, F + 0.42, cabin.from - 2.15);
  // outboards on the transom.
  for (const x of [0.65, -0.65]) {
    solid.box(tone.dark, 0.42, 0.7, 0.55, x, 0.55, -length / 2 - 0.25);
    solid.box(tone.steel, 0.12, 0.8, 0.18, x, -0.25, -length / 2 - 0.3);
  }
  // bow rails and a mooring post.
  const rail = (z) => [beam / 2 - 0.12, F + 0.7, z];
  for (const x of [1, -1]) {
    const a = rail(cabin.to + 0.3),
      b = rail(length / 2 - 1.6);
    solid.strut(tone.grey, [x * a[0], a[1], a[2]], [x * b[0] * 0.75, b[1] + 0.25, b[2]], 0.025);
    for (const z of [cabin.to + 0.5, cabin.to + 1.6]) solid.post(tone.grey, 0.025, 0.7, x * (beam / 2 - 0.14), F, z);
  }
  solid.post(tone.steel, 0.1, 0.3, 0, F + 0.2, length / 2 - 1.4);
  // life rings on the cabin sides.
  for (const x of [1, -1]) solid.add(new T.TorusGeometry(0.28, 0.07, 5, 10), tone.orange, at(x * (cabin.w / 2 + 0.06), F + 0.4, mid - 1.6, Math.PI / 2));
  // a mast light and side lights: red to port, green to starboard.
  solid.post(tone.grey, 0.03, 0.7, 0, F + 1.6, cabin.to - 0.2);
  glow.box("#fff8e0", 0.14, 0.12, 0.14, 0, F + 2.3, cabin.to - 0.2);
  glow.box(tone.red, 0.08, 0.12, 0.2, cabin.w / 2 + 0.26, F + 1.5, cabin.to + 0.2);
  glow.box(tone.green, 0.08, 0.12, 0.2, -cabin.w / 2 - 0.26, F + 1.5, cabin.to + 0.2);
  return { solid, glass, glow, top: F + 2.42 };
}

// ------------------------------------------------------------------ launch

// a multi-deck river launch: a steel hull, three passenger decks with open
// galleries and painted rails, a wheelhouse forward on the top deck.
function launch(accent) {
  const { length, beam } = KINDS.launch;
  const solid = new Parts(),
    glass = new Parts(),
    glow = new Parts();
  const F = 1.4;
  hull(solid, {
    length,
    beam,
    draft: 1.6,
    freeboard: F,
    sheer: 0.7,
    entry: 0.7,
    transom: 0.96,
    deck: tone.deck,
    section: [
      [1, F],
      [1, F - 0.35],
      [1, 0.35],
      [0.97, 0.05],
      [0.85, -0.5],
      [0.4, -0.95],
      [0, -1],
    ],
    bands: [tone.white, accent, tone.dark, tone.antifoul, tone.antifoul, tone.antifoul],
  });
  const decks = 3,
    tier = 2.35;
  const body = (k) => ({ w: beam - 0.6 - k * 0.5, from: -length / 2 + 2 + k * 1.2, to: length / 2 - 8 - k * 2.6 });
  for (let k = 0; k < decks; k++) {
    const { w, from, to } = body(k);
    const y = F + k * tier;
    const L = to - from,
      mid = (from + to) / 2;
    // the enclosed saloon inside an open gallery.
    solid.box(tone.cream, w - 1.6, tier - 0.25, L - 1, 0, y, mid);
    for (let z = from + 1; z < to - 1; z += 2.2) glass.box(tone.dark, w - 1.56, 0.8, 1.2, 0, y + 0.9, z + 0.6);
    // the deck above, its edge painted, and gallery posts and rails.
    solid.box(tone.white, w + 0.2, 0.2, L + 0.6, 0, y + tier - 0.2, mid);
    solid.box(k % 2 ? tone.green : accent, w + 0.24, 0.1, L + 0.64, 0, y + tier - 0.26, mid);
    for (const x of [1, -1]) {
      solid.box(k ? tone.green : accent, 0.05, 0.75, L, (x * w) / 2, y, mid);
      for (let z = from; z <= to; z += 2.4) solid.post(tone.white, 0.06, tier - 0.2, (x * w) / 2, y, z);
    }
    for (let z = from + 1; z < to - 1; z += 4.4) glow.box("#ffe2a8", 0.4, 0.08, 0.4, 0, y + tier - 0.32, z);
  }
  // the wheelhouse on the top deck, forward, with a wide window band.
  const top = body(decks - 1),
    y = F + decks * tier;
  solid.box(tone.white, beam - 3.4, 2.2, 3.2, 0, y, top.to - 2.1);
  glass.box(tone.dark, beam - 3.36, 0.8, 3.24, 0, y + 1.1, top.to - 2.1);
  solid.box(tone.white, beam - 2.8, 0.16, 4, 0, y + 2.2, top.to - 2.1);
  solid.post(tone.steel, 0.06, 2.2, 0, y + 2.36, top.to - 2.6);
  glow.box("#fff8e0", 0.2, 0.18, 0.2, 0, y + 4.5, top.to - 2.6);
  glow.box(tone.red, 0.1, 0.2, 0.3, (beam - 2.8) / 2 + 0.05, y + 2.1, top.to - 0.6);
  glow.box(tone.green, 0.1, 0.2, 0.3, -(beam - 2.8) / 2 - 0.05, y + 2.1, top.to - 0.6);
  // the open foredeck with bollards and a capstan.
  for (const x of [1.6, -1.6]) solid.post(tone.dark, 0.16, 0.5, x, F + 0.3, length / 2 - 5);
  solid.post(tone.steel, 0.35, 0.4, 0, F + 0.3, length / 2 - 3.5, 8);
  // tyres slung along the rubbing strake, as fenders.
  for (const x of [1, -1])
    for (let z = -length / 2 + 4; z < length / 2 - 6; z += 4)
      solid.add(new T.TorusGeometry(0.32, 0.12, 4, 8), tone.dark, at(x * (beam / 2 + 0.08), F - 0.6, z, Math.PI / 2));
  return { solid, glass, glow, top: y + 4.6 };
}

// ---------------------------------------------------------- crossing boat

// a wooden country boat with a curved roof of tin over the middle and a
// small engine at the stern, the kind that ferries people across the river.
function countryBoat(accent) {
  const { length, beam } = KINDS.crossing;
  const solid = new Parts(),
    glass = new Parts(),
    glow = new Parts();
  const F = 0.55;
  hull(solid, {
    length,
    beam,
    draft: 0.35,
    freeboard: F,
    sheer: 0.55,
    stern: 0.4,
    entry: 0.6,
    transom: 0.55,
    well: 2,
    deck: tone.teak,
    section: [
      [1, F],
      [1, F - 0.12],
      [0.98, F - 0.22],
      [0.9, 0.05],
      [0.5, -0.7],
      [0, -1],
    ],
    bands: [accent, tone.wood, tone.wood, tone.wood, tone.wood],
  });
  // the hooped roof: a run of flat slats that follow an arch.
  const roof = { from: -1.4, to: 1.6, r: beam * 0.45 };
  for (let i = 0; i < 7; i++) {
    const a0 = (Math.PI * i) / 7,
      a1 = (Math.PI * (i + 1)) / 7;
    const p = (a) => [Math.cos(a) * roof.r, F + 0.55 + Math.sin(a) * roof.r * 0.85];
    const [x0, y0] = p(a0),
      [x1, y1] = p(a1);
    solid.add(face([
      [x0, y0, roof.from],
      [x1, y1, roof.from],
      [x1, y1, roof.to],
      [x0, y0, roof.to],
    ]), tone.tin);
    solid.add(face([
      [x1, y1, roof.from],
      [x0, y0, roof.from],
      [x0, y0, roof.to],
      [x1, y1, roof.to],
    ]), tone.tin);
  }
  for (const x of [1, -1]) for (const z of [roof.from, roof.to]) solid.post(tone.wood, 0.04, 0.6, x * roof.r, F, z);
  // thwarts to sit on.
  for (const z of [-2.6, 0, 2.4]) solid.box(tone.teak, beam - 0.4, 0.06, 0.3, 0, F - 0.12, z);
  // the engine and its long tail shaft.
  solid.box(tone.dark, 0.5, 0.4, 0.6, 0, F - 0.1, -length / 2 + 0.9);
  solid.strut(tone.steel, [0, F, -length / 2 + 0.7], [0, -0.3, -length / 2 - 1.4], 0.04);
  glow.box("#fff3cf", 0.1, 0.1, 0.1, 0, F + 1.5, roof.to);
  return { solid, glass, glow, top: F + 0.55 + roof.r * 0.85 + 0.1 };
}

const builders = { taxi: waterTaxi, launch, crossing: countryBoat };

export function createBoatKit() {
  const materials = {
    // double sided: the lofted hull and the thin roofs are seen from both faces.
    solid: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, flatShading: true, side: T.DoubleSide }),
    glass: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.6, side: T.DoubleSide }),
    glow: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    water: new T.MeshStandardMaterial({
      color: "#3b6b74",
      roughness: 0.1,
      metalness: 0.3,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  };
  const cache = new Map();
  // the merged geometries for one kind and accent colour, shared by every boat.
  function model(kind, accent) {
    const key = kind + accent;
    if (!cache.has(key)) {
      const built = builders[kind](accent);
      cache.set(key, {
        top: built.top,
        parts: ["solid", "glass", "glow"].map((name) => [name, built[name].merge()]).filter(([, g]) => g),
      });
    }
    return cache.get(key);
  }
  function wakeGeometry(kind) {
    // a kelvin wedge (about 19.5 degrees each side) and a bow wave, as quads
    // of foam that fade aft. scaled along z with speed.
    const { length, beam } = KINDS[kind];
    const spread = Math.tan((19.5 * Math.PI) / 180);
    const reach = length * 2.2 + 10;
    const positions = [],
      colors = [];
    const push = (p, a) => {
      positions.push(...p);
      colors.push(1, 1, 1, a);
    };
    for (const side of [1, -1]) {
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const u0 = i / steps,
          u1 = (i + 1) / steps;
        const z0 = length * 0.35 - u0 * reach,
          z1 = length * 0.35 - u1 * reach;
        const w0 = beam * 0.45 + u0 * reach * spread,
          w1 = beam * 0.45 + u1 * reach * spread;
        const t0 = 0.4 + u0 * 1.4,
          t1 = 0.4 + u1 * 1.4;
        const a0 = 0.3 * (1 - u0) ** 1.5,
          a1 = 0.3 * (1 - u1) ** 1.5;
        const p = (w, z) => [side * w, 0, z];
        push(p(w0, z0), a0), push(p(w1 + t1, z1), 0), push(p(w1, z1), a1);
        push(p(w0, z0), a0), push(p(w0 + t0, z0), 0), push(p(w1 + t1, z1), 0);
      }
    }
    // the churned water straight astern.
    const z0 = -length / 2,
      z1 = -length / 2 - reach * 0.45,
      w = beam * 0.35;
    for (const [p, a] of [
      [[w, 0, z0], 0.3], [[-w * 1.6, 0, z1], 0], [[-w, 0, z0], 0.3],
      [[w, 0, z0], 0.3], [[w * 1.6, 0, z1], 0], [[-w * 1.6, 0, z1], 0],
    ])
      push(p, a);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
    return g;
  }
  const wakes = new Map();
  function create(kind, accent = "#0f7c8c") {
    const { parts, top } = model(kind, accent);
    const group = new T.Group();
    group.name = "dhaka-boat-" + kind;
    const hullGroup = new T.Group();
    for (const [name, geometry] of parts) {
      const mesh = new T.Mesh(geometry, materials[name]);
      mesh.castShadow = name !== "glow";
      mesh.receiveShadow = name === "solid";
      hullGroup.add(mesh);
    }
    group.add(hullGroup);
    if (!wakes.has(kind)) wakes.set(kind, wakeGeometry(kind));
    const foam = new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const wake = new T.Mesh(wakes.get(kind), foam);
    wake.renderOrder = 2;
    wake.frustumCulled = false;
    group.add(wake);
    return {
      group,
      top,
      // pose from boatPose(): x, y, z, dx, dz, roll, pitch, wake 0..1.
      update(p, lights = 0) {
        group.position.set(p.x, 0, p.z);
        group.rotation.set(0, Math.atan2(p.dx, p.dz), 0);
        hullGroup.position.y = p.y;
        hullGroup.rotation.set(-p.pitch, 0, p.roll, "YXZ");
        // the wake lies on the surface, not on the dipping hull.
        wake.position.y = WATER + 0.03;
        wake.scale.set(1, 1, 0.35 + 0.65 * p.wake);
        foam.opacity = Math.min(1, p.wake * 1.2) * (p.dip > 0.05 ? 0.4 : 1);
        wake.visible = foam.opacity > 0.02;
        materials.glow.color.setScalar(0.35 + 0.65 * lights);
      },
      dispose() {
        group.removeFromParent();
        foam.dispose();
      },
    };
  }
  // flat water over the mapped water areas, so the routes read as water up close.
  function surface(areas) {
    const all = [];
    for (const area of areas)
      for (const [outer, ...holes] of area.polygons) {
        const contour = outer.map(([x, z]) => new T.Vector2(x, z));
        const inner = holes.map((h) => h.map(([x, z]) => new T.Vector2(x, z)));
        const flat = [...contour, ...inner.flat()];
        const positions = [];
        for (const tri of T.ShapeUtils.triangulateShape(contour, inner))
          for (const i of tri) positions.push(flat[i].x, WATER, flat[i].y);
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
        // shape winding varies by source ring; face every triangle up.
        const p = g.getAttribute("position");
        for (let i = 0; i < p.count; i += 3) {
          const ax = p.getX(i), az = p.getZ(i), bx = p.getX(i + 1), bz = p.getZ(i + 1), cx = p.getX(i + 2), cz = p.getZ(i + 2);
          if ((bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0) {
            p.setXYZ(i + 1, cx, WATER, cz);
            p.setXYZ(i + 2, bx, WATER, bz);
          }
        }
        g.computeVertexNormals();
        all.push(g);
      }
    const geometry = T.mergeGeometries(all);
    for (const g of all) g.dispose();
    geometry.computeBoundingSphere();
    const mesh = new T.Mesh(geometry, materials.water);
    mesh.name = "dhaka-water";
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 1;
    return mesh;
  }
  // a floating pontoon beside each berth, a gangway to the bank and a
  // small shelter. jetties: [{ berth, landing, large }] in world metres.
  function jetties(list) {
    const parts = new Parts(),
      lit = new Parts();
    for (const j of list) {
      const [bx, bz] = j.berth,
        [lx, lz] = j.landing;
      const d = Math.hypot(lx - bx, lz - bz) || 1;
      const ux = (lx - bx) / d,
        uz = (lz - bz) / d;
      const beam = j.large ? KINDS.launch.beam : KINDS.taxi.beam;
      const w = j.large ? 7 : 3.6,
        l = j.large ? 30 : 12;
      const off = beam / 2 + 0.4 + w / 2;
      const cx = bx + ux * off,
        cz = bz + uz * off;
      const yaw = Math.atan2(ux, uz);
      const frame = (x, y, z) => at(cx + Math.sin(yaw) * z + Math.cos(yaw) * x, y, cz + Math.cos(yaw) * z - Math.sin(yaw) * x, yaw);
      parts.add(new T.BoxGeometry(l, 0.7, w), tone.steel, frame(0, WATER + 0.05, 0));
      parts.add(new T.BoxGeometry(l - 0.3, 0.06, w - 0.3), tone.grey, frame(0, WATER + 0.42, 0));
      // rails on the shore side and the ends, open along the berth.
      parts.add(new T.BoxGeometry(l, 0.08, 0.08), tone.yellow, frame(0, WATER + 1.4, w / 2 - 0.1));
      for (let x = -l / 2 + 0.2; x <= l / 2; x += 2) parts.add(new T.BoxGeometry(0.06, 1, 0.06), tone.grey, frame(x, WATER + 0.9, w / 2 - 0.1));
      // a shelter roof on four posts.
      const roof = Math.min(l * 0.6, 14);
      for (const x of [-roof / 2 + 0.3, roof / 2 - 0.3])
        for (const z of [-w / 2 + 0.4, w / 2 - 0.4]) parts.add(new T.CylinderGeometry(0.06, 0.06, 2.4, 6), tone.grey, frame(x, WATER + 1.65, z));
      parts.add(new T.BoxGeometry(roof + 0.6, 0.12, w + 0.4), j.large ? tone.red : "#0f7c8c", frame(0, WATER + 2.9, 0));
      lit.add(new T.BoxGeometry(0.5, 0.08, 0.3), "#fff2cf", frame(0, WATER + 2.82, 0));
      // the gangway climbs from the pontoon to the bank.
      const reach = Math.min(22, Math.max(4, d - off - w / 2));
      const g0 = [cx + ux * (w / 2), WATER + 0.45, cz + uz * (w / 2)],
        g1 = [g0[0] + ux * reach, 0.35, g0[2] + uz * reach];
      const mid = [(g0[0] + g1[0]) / 2, (g0[1] + g1[1]) / 2, (g0[2] + g1[2]) / 2];
      const pitch = Math.atan2(g1[1] - g0[1], reach);
      parts.add(new T.BoxGeometry(1.6, 0.12, reach), tone.grey, at(mid[0], mid[1], mid[2], yaw, -pitch));
      for (const side of [1, -1]) {
        const sx = Math.cos(yaw) * 0.8 * side,
          sz = -Math.sin(yaw) * 0.8 * side;
        parts.strut(tone.yellow, [g0[0] + sx, g0[1] + 1, g0[2] + sz], [g1[0] + sx, g1[1] + 1, g1[2] + sz], 0.04);
      }
    }
    const group = new T.Group();
    group.name = "dhaka-jetties";
    for (const [bucket, material] of [
      [parts, materials.solid],
      [lit, materials.glow],
    ]) {
      const geometry = bucket.merge();
      if (!geometry) continue;
      const mesh = new T.Mesh(geometry, material);
      mesh.castShadow = material === materials.solid;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }
  return {
    create,
    surface,
    jetties,
    model,
    materials,
    dispose() {
      for (const { parts } of cache.values()) for (const [, g] of parts) g.dispose();
      for (const g of wakes.values()) g.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}
