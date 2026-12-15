import * as T from "./three.js";
import { Parts, at, face, hull } from "./boats.js";
import { BEAM, LENGTH, WATER } from "./noka-physics.js";

// an original low-poly noka, bangladesh's long wooden country boat, built from
// primitives in metres: a tarred bottom, oiled planking, a hull that sweeps up
// to a tall stem and stern, painted bands and diamonds near the ends, plank
// thwarts and a steering oar. the variants add a woven bamboo chhoi, a pair of
// rowing oars, a lagi pole or a small shallow engine. no textures, no copied
// art. local frame: +z to the bow, +x to port, y up from the waterline.

export const paint = {
  tar: "#221d18",
  wood: "#7a5534",
  oiled: "#8d6239",
  plank: "#a57a4d",
  bamboo: "#c9a66b",
  rib: "#87643a",
  white: "#efe9da",
  yellow: "#f0c030",
  skin: "#8a5a3c",
  hair: "#1b1714",
  engine: "#2f6b45",
  steel: "#4a5157",
};
// the band under the gunwale; each ghat's boats wear their own.
export const ACCENTS = ["#1d5fa8", "#c8322a", "#1f8a4a", "#d9802a", "#7a3f9a"];

const F = 0.5; // freeboard amidships
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const SHAPE = { sheer: 0.95, stern: 0.75, entry: 0.55, transom: 0.16 };
// the hull's half beam and sheer height at a station t (0 stern, 1 stem),
// the same curves boats.js lofts.
function station(t) {
  const { sheer, stern, entry, transom } = SHAPE;
  const taper = t < entry ? transom + (1 - transom) * smooth(0, 0.3, t) : Math.cos(((t - entry) / (1 - entry)) * Math.PI * 0.5) ** 0.85;
  const rise = sheer * smooth(0.55, 1, t) ** 1.4 + stern * smooth(0.4, 0, t) ** 1.4;
  return { half: Math.max(0.02, (BEAM / 2) * taper), top: F + rise, z: -LENGTH / 2 + t * LENGTH };
}

// a person from boxes: sitting on a thwart, kneeling or standing.
function person(p, { x = 0, y = F - 0.1, z = 0, ry = 0, stand = false, shirt = "#e8e2d0", lungi = "#2d5f7a", wrap = "#b8322e" }) {
  const m = (dx, dy, dz) => at(x + Math.cos(ry) * dx + Math.sin(ry) * dz, y + dy, z - Math.sin(ry) * dx + Math.cos(ry) * dz, ry);
  if (stand) {
    p.add(new T.BoxGeometry(0.34, 0.8, 0.24), lungi, m(0, 0.4, 0));
    p.add(new T.BoxGeometry(0.4, 0.58, 0.26), shirt, m(0, 1.09, 0));
    p.add(new T.BoxGeometry(0.2, 0.22, 0.2), paint.skin, m(0, 1.52, 0.01));
    p.add(new T.BoxGeometry(0.23, 0.08, 0.23), wrap, m(0, 1.66, 0.01));
  } else {
    // seated: thighs forward, the lungi to the shins.
    p.add(new T.BoxGeometry(0.34, 0.16, 0.42), lungi, m(0, 0.08, 0.12));
    p.add(new T.BoxGeometry(0.3, 0.38, 0.14), lungi, m(0, -0.12, 0.32));
    p.add(new T.BoxGeometry(0.4, 0.52, 0.24), shirt, m(0, 0.42, -0.04));
    p.add(new T.BoxGeometry(0.2, 0.22, 0.2), paint.skin, m(0, 0.82, -0.03));
    p.add(new T.BoxGeometry(0.22, 0.06, 0.22), paint.hair, m(0, 0.95, -0.03));
  }
}

// the boat itself and everything fixed to it.
function build(variant, accent, crew) {
  const solid = new Parts();
  hull(solid, {
    length: LENGTH,
    beam: BEAM,
    draft: 0.42,
    sheer: SHAPE.sheer,
    stern: SHAPE.stern,
    entry: SHAPE.entry,
    transom: SHAPE.transom,
    well: 2,
    deck: paint.plank,
    section: [
      [1, F],
      [1, F - 0.09],
      [0.98, F - 0.2],
      [0.9, 0.05],
      [0.5, -0.7],
      [0, -1],
    ],
    bands: [accent, paint.oiled, paint.wood, paint.tar, paint.tar],
  });
  // painted diamonds in yellow and white along the upswept ends.
  for (const end of [0.86, 0.14])
    for (let k = 0; k < 3; k++) {
      const t = end + (end > 0.5 ? -1 : 1) * k * 0.035;
      const s = station(t);
      for (const side of [1, -1]) {
        const y = s.top - 0.16;
        solid.add(new T.BoxGeometry(0.02, 0.13, 0.13), k % 2 ? paint.white : paint.yellow, at(side * (s.half + 0.012), y, s.z, 0, Math.PI / 4));
      }
    }
  // a white line at the sheer of the upswept bow.
  for (const side of [1, -1]) {
    const a = station(0.7),
      b = station(0.93);
    solid.strut(paint.white, [side * a.half, a.top - 0.03, a.z], [side * b.half, b.top - 0.03, b.z], 0.018, 4);
  }
  // thwarts across the hull, and a raised stern deck for the steersman.
  for (const t of [0.3, 0.45, 0.62, 0.74]) {
    const s = station(t);
    solid.box(paint.plank, s.half * 2 - 0.08, 0.05, 0.24, 0, F - 0.16, s.z);
  }
  const back = station(0.1);
  solid.box(paint.plank, back.half * 2, 0.05, 0.9, 0, F - 0.05, back.z + 0.3);
  // the steering oar (hal) hangs over the stern quarter.
  const stern = station(0.05);
  solid.strut(paint.wood, [0.18, stern.top, stern.z + 0.4], [0.32, -0.45, stern.z - 1.3], 0.035);
  solid.box(paint.wood, 0.05, 0.5, 0.26, 0.33, -0.75, stern.z - 1.38, 0, -0.5);
  // the chhoi: a half barrel of woven bamboo on hooped ribs over the middle.
  let top = station(1).top;
  if (variant === "chhoi") {
    const from = -1.7,
      to = 1.5,
      r = 0.74,
      y0 = F - 0.05;
    const arc = (a) => [Math.cos(a) * r, y0 + Math.sin(a) * r * 1.05];
    for (let i = 0; i < 10; i++) {
      const [x0, ya] = arc((Math.PI * i) / 10),
        [x1, yb] = arc((Math.PI * (i + 1)) / 10);
      solid.add(face([[x0, ya, from], [x1, yb, from], [x1, yb, to], [x0, ya, to]]), i % 2 ? paint.bamboo : "#bf9b60");
    }
    for (const z of [from, (from + to) / 2, to])
      for (let i = 0; i < 10; i++) {
        const [x0, ya] = arc((Math.PI * i) / 10),
          [x1, yb] = arc((Math.PI * (i + 1)) / 10);
        solid.strut(paint.rib, [x0 * 1.02, ya + 0.01, z], [x1 * 1.02, yb + 0.01, z], 0.025, 4);
      }
    top = Math.max(top, y0 + r * 1.05 + 0.05);
  }
  // the shallow engine: a green block with a flywheel, an exhaust and a long
  // tail shaft angled down astern to the propeller.
  if (variant === "motor") {
    const z = -LENGTH / 2 + 1.5;
    solid.box(paint.engine, 0.42, 0.36, 0.62, 0, F - 0.12, z);
    solid.add(new T.CylinderGeometry(0.2, 0.2, 0.06, 10), paint.steel, at(0.24, F + 0.08, z + 0.1, 0, 0, Math.PI / 2));
    solid.strut(paint.steel, [-0.12, F + 0.24, z - 0.1], [-0.12, F + 0.62, z - 0.18], 0.03);
    solid.strut(paint.steel, [0, F, z - 0.3], [0, -0.35, -LENGTH / 2 - 1.5], 0.035);
    solid.box(paint.steel, 0.3, 0.06, 0.05, 0, -0.38, -LENGTH / 2 - 1.55);
  }
  // the crew: who rows sits forward or stands at the bow with the pole; the
  // engine's driver sits at the tiller; a passenger sits amidships.
  const rower = crew.rower;
  if (rower) {
    const shirt = rower === "player" ? "#f2b33d" : "#e8e2d0";
    if (variant === "pole") person(solid, { z: station(0.72).z, y: F - 0.14, stand: true, shirt, ry: 0.3 });
    else if (variant === "motor") person(solid, { z: -LENGTH / 2 + 0.6, ry: 0, shirt });
    else person(solid, { z: station(0.62).z - 0.05, y: F - 0.1, ry: 0, shirt });
  }
  if (crew.passenger) person(solid, { z: station(0.45).z, y: F - 0.1, ry: Math.PI, shirt: "#f2b33d", lungi: "#3b3b46", wrap: "#3b3b46" });
  return { geometry: solid.merge(), top };
}

// the oar or pole the crew works, apart so it can sweep with the stroke.
function oarGeometry() {
  const p = new Parts();
  p.strut(paint.wood, [0, 0, 0], [1.7, -0.32, 0], 0.03, 5);
  p.strut(paint.wood, [0, 0, 0], [-0.9, 0.12, 0], 0.03, 5);
  p.add(new T.BoxGeometry(0.62, 0.025, 0.18), paint.oiled, at(1.95, -0.37, 0, 0, 0, -0.18));
  return p.merge();
}
function poleGeometry() {
  const p = new Parts();
  p.strut(paint.bamboo, [0, -2.6, 0], [0, 3.2, 0], 0.035, 5);
  for (let y = -2.2; y < 3; y += 0.7) p.post(paint.rib, 0.04, 0.03, 0, y, 0, 5);
  return p.merge();
}

// a foam wake: a vee from the stem and a short band astern, faded by speed.
function wakeGeometry() {
  const positions = [],
    colors = [];
  const push = (x, z, a) => {
    positions.push(x, 0, z);
    colors.push(1, 1, 1, a);
  };
  for (const side of [1, -1]) {
    const reach = 14;
    for (let i = 0; i < 6; i++) {
      const u0 = i / 6,
        u1 = (i + 1) / 6;
      const z0 = LENGTH * 0.42 - u0 * reach,
        z1 = LENGTH * 0.42 - u1 * reach;
      const w0 = 0.35 + u0 * reach * 0.36,
        w1 = 0.35 + u1 * reach * 0.36;
      const a0 = 0.32 * (1 - u0) ** 1.5,
        a1 = 0.32 * (1 - u1) ** 1.5;
      push(side * w0, z0, a0), push(side * (w1 + 0.5), z1, 0), push(side * w1, z1, a1);
      push(side * w0, z0, a0), push(side * (w0 + 0.4), z0, 0), push(side * (w1 + 0.5), z1, 0);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
  return g;
}

export function createNokaKit() {
  const materials = {
    solid: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, flatShading: true, side: T.DoubleSide }),
    foam: new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  };
  const cache = new Map();
  const shared = { oar: null, pole: null, wake: null };
  function model(variant, accent, crew = {}) {
    const key = [variant, accent, crew.rower ?? "", crew.passenger ? 1 : 0].join("|");
    if (!cache.has(key)) cache.set(key, build(variant, accent, crew));
    return cache.get(key);
  }
  // one boat: the hull group rolls and pitches; oars sweep with the stroke.
  function create(variant, accent = ACCENTS[0], crew = {}) {
    const { geometry, top } = model(variant, accent, crew);
    const group = new T.Group();
    group.name = "dhaka-noka-" + variant;
    const body = new T.Group();
    const mesh = new T.Mesh(geometry, materials.solid);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    body.add(mesh);
    group.add(body);
    const oars = [];
    if (crew.rower && (variant === "oars" || variant === "chhoi")) {
      shared.oar ??= oarGeometry();
      const z = station(0.62).z + 0.35;
      for (const side of [1, -1]) {
        const pivot = new T.Group();
        pivot.position.set(side * (BEAM / 2 - 0.05), F + 0.12, z);
        const oar = new T.Mesh(shared.oar, materials.solid);
        oar.castShadow = true;
        oar.scale.x = side;
        pivot.add(oar);
        body.add(pivot);
        oars.push({ pivot, side });
      }
    }
    let pole = null;
    if (crew.rower && variant === "pole") {
      shared.pole ??= poleGeometry();
      pole = new T.Group();
      pole.position.set(0.32, F + 1.0, station(0.72).z + 0.2);
      const m = new T.Mesh(shared.pole, materials.solid);
      m.castShadow = true;
      pole.add(m);
      body.add(pole);
    }
    shared.wake ??= wakeGeometry();
    const foam = materials.foam.clone();
    const wake = new T.Mesh(shared.wake, foam);
    wake.renderOrder = 2;
    wake.frustumCulled = false;
    group.add(wake);
    return {
      group,
      top,
      // pose: { x, z, hx, hz, speed, phase, working, clock, dip }.
      update(p) {
        group.position.set(p.x, 0, p.z);
        group.rotation.set(0, Math.atan2(p.hx, p.hz), 0);
        const c = p.clock ?? 0;
        body.position.y = WATER + Math.sin(c * 1.4) * 0.03 - Math.min(0.06, p.speed * 0.015);
        body.rotation.set(-0.01 * Math.sin(c * 1.1) - Math.min(0.03, p.speed * 0.008), 0, 0.02 * Math.sin(c * 0.9 + 1), "YXZ");
        // a stroke: the blades sweep aft through the water, then lift forward.
        const a = (p.phase ?? 0) * Math.PI * 2;
        for (const o of oars) {
          const sweep = p.working ? Math.sin(a) * 0.55 : 0.15;
          o.pivot.rotation.set(0, o.side * sweep, p.working ? 0.12 * Math.cos(a) : -0.1);
        }
        if (pole) pole.rotation.set(p.working ? -0.35 - 0.25 * Math.sin(a) : -0.08, 0, 0.12);
        wake.position.y = WATER + 0.03;
        foam.opacity = Math.min(1, p.speed / 2.2);
        wake.visible = foam.opacity > 0.03;
        wake.scale.set(1, 1, 0.4 + Math.min(1, p.speed / 3) * 0.6);
      },
      dispose() {
        group.removeFromParent();
        foam.dispose();
      },
    };
  }
  // a small bamboo landing at each ghat: a plank walk on stakes from the bank
  // to the berth. list: [{ berth, heading, landing }].
  function landings(list) {
    const p = new Parts();
    for (const g of list) {
      const [bx, bz] = g.berth,
        [lx, lz] = g.landing;
      // the walk starts beside the moored boat, on the bank side.
      const sx = -g.heading[1],
        sz = g.heading[0];
      const toward = (lx - bx) * sx + (lz - bz) * sz > 0 ? 1 : -1;
      const ax = bx + sx * toward * 1.4,
        az = bz + sz * toward * 1.4;
      const d = Math.min(26, Math.hypot(lx - ax, lz - az));
      const ux = (lx - ax) / (Math.hypot(lx - ax, lz - az) || 1),
        uz = (lz - az) / (Math.hypot(lx - ax, lz - az) || 1);
      const yaw = Math.atan2(ux, uz);
      const mid = [ax + (ux * d) / 2, az + (uz * d) / 2];
      p.add(new T.BoxGeometry(1.2, 0.06, d), paint.plank, at(mid[0], 0.32, mid[1], yaw, -Math.atan2(0.3, d)));
      for (let s = 0; s <= d; s += 1.6)
        for (const side of [0.62, -0.62]) {
          const x = ax + ux * s + Math.cos(yaw) * side,
            z = az + uz * s - Math.sin(yaw) * side;
          p.post(paint.bamboo, 0.05, 1.8, x, -1.2, z, 5);
        }
      // a bamboo hitching post beside the berth.
      p.post(paint.bamboo, 0.07, 2.4, bx + sx * toward * 1.2 + g.heading[0] * 3, -1.2, bz + sz * toward * 1.2 + g.heading[1] * 3, 6);
    }
    const geometry = p.merge();
    const mesh = new T.Mesh(geometry, materials.solid);
    mesh.name = "dhaka-noka-ghats";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
  return {
    create,
    model,
    landings,
    materials,
    dispose() {
      for (const { geometry } of cache.values()) geometry.dispose();
      for (const g of Object.values(shared)) g?.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}
