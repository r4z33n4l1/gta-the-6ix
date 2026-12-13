// dhaka's crowd figures: low-poly people in six original outfits, each one
// geometry drawn as a single instanced batch. per-instance attributes carry
// skin, top, bottom and accent colours, and the vertex shader swings legs and
// arms, so a person costs one matrix and four colours however busy the street.
// local axes: +z ahead, +x to the person's left, y up from the pavement.
import * as T from "./three.js";
import { hash } from "./fleet.js";

const TAU = Math.PI * 2;
// gl.DYNAMIC_DRAW: these buffers are rewritten every frame.
const DYNAMIC = 35048;
// vertex parts, which pick a colour in the shader.
export const PART = { skin: 0, hair: 1, top: 2, bottom: 3, accent: 4, shoes: 5 };
// limbs swing about the hip (legs, +-1) or the shoulder (arms, +-2).
export const PIVOT = { hip: 0.92, shoulder: 1.42 };

function figure() {
  const parts = [];
  const m = new T.Matrix4(),
    r = new T.Matrix4();
  function put(geometry, part, limb = 0, tone = 1, [x = 0, y = 0, z = 0] = [], [rx = 0, ry = 0, rz = 0] = [], scale) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute("uv");
    m.makeTranslation(x, y, z);
    if (ry) m.multiply(r.makeRotationY(ry));
    if (rx) m.multiply(r.makeRotationX(rx));
    if (rz) m.multiply(r.makeRotationZ(rz));
    if (scale) m.multiply(r.makeScale(...scale));
    g.applyMatrix4(m);
    const n = g.attributes.position.count;
    g.setAttribute("color", new T.Float32BufferAttribute(new Float32Array(n * 3).fill(tone), 3));
    g.setAttribute("part", new T.Float32BufferAttribute(new Float32Array(n).fill(part), 1));
    g.setAttribute("limb", new T.Float32BufferAttribute(new Float32Array(n).fill(limb), 1));
    parts.push(g);
    return g;
  }
  // a tapered tube between two heights, flattened front to back by depth.
  const tube = (top, bottom, y0, y1, part, { x = 0, z = 0, limb = 0, tone = 1, depth = 1, sides = 7, open = false } = {}) =>
    put(new T.CylinderGeometry(top, bottom, y0 - y1, sides, 1, open), part, limb, tone, [x, (y0 + y1) / 2, z], [], [1, 1, depth]);
  const ball = (radius, part, at, scale = [1, 1, 1], limb = 0, tone = 1) => put(new T.SphereGeometry(radius, 7, 5), part, limb, tone, at, [], scale);
  const box = (w, h, d, part, at, rot, limb = 0, tone = 1) => put(new T.BoxGeometry(w, h, d), part, limb, tone, at, rot);
  return {
    tube,
    ball,
    box,
    build() {
      const merged = T.mergeGeometries(parts);
      for (const g of parts) g.dispose();
      merged.computeVertexNormals();
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      return merged;
    },
  };
}

// shared pieces: head and hair, arms that swing, shoes on swinging feet.
function head(f, { hair = true, cap = false } = {}) {
  f.tube(0.045, 0.05, 1.5, 1.41, PART.skin);
  f.ball(0.1, PART.skin, [0, 1.585, 0.005], [0.9, 1.08, 0.98]);
  if (hair) f.ball(0.104, PART.hair, [0, 1.615, -0.012], [0.95, 0.78, 1]);
  if (cap) f.tube(0.086, 0.09, 1.7, 1.64, PART.accent, { sides: 9 });
}
function arms(f, sleeve = "short") {
  for (const side of [-1, 1]) {
    const x = side * 0.205,
      limb = side * 2;
    const long = sleeve === "long";
    f.tube(0.054, 0.048, 1.43, long ? 1.18 : 1.24, PART.top, { x, limb });
    f.tube(0.046, 0.04, long ? 1.18 : 1.24, 0.98, long ? PART.top : PART.skin, { x, limb });
    f.ball(0.045, PART.skin, [x, 0.95, 0.01], [0.8, 1.1, 0.9], limb);
  }
}
function legs(f, { from = 0.92, part = PART.bottom, top = 0.072, bottom = 0.056, shoes = true } = {}) {
  for (const side of [-1, 1]) {
    f.tube(top, bottom, from, 0.08, part, { x: side * 0.092, limb: side });
    if (shoes) f.box(0.1, 0.07, 0.24, PART.shoes, [side * 0.092, 0.035, 0.045], [], side);
  }
}
function torso(f, part = PART.top) {
  f.tube(0.19, 0.165, 1.45, 0.93, part, { depth: 0.62, sides: 8 });
  f.ball(0.2, part, [0, 1.4, 0], [1.02, 0.32, 0.62]);
}

export const OUTFITS = {
  // shirt and trousers, the most common dress on the street.
  shirt() {
    const f = figure();
    head(f);
    torso(f);
    f.tube(0.172, 0.17, 0.99, 0.84, PART.bottom, { depth: 0.7, sides: 8 });
    f.box(0.33, 0.035, 0.23, PART.shoes, [0, 0.96, 0], [], 0, 0.5);
    arms(f);
    legs(f);
    return f.build();
  },
  // a checked lungi to the ankles, a vest or shirt, sandals.
  lungi() {
    const f = figure();
    head(f);
    torso(f);
    arms(f);
    // six bands of the tube, alternately shaded, read as the woven checks.
    for (let i = 0; i < 6; i++) {
      const y0 = 0.99 - i * 0.145;
      f.tube(0.18 + 0.006 * i, 0.186 + 0.006 * i, y0, y0 - 0.145, PART.bottom, { depth: 0.78, sides: 9, tone: i % 2 ? 0.74 : 1, open: i > 0 });
    }
    f.box(0.37, 0.05, 0.25, PART.bottom, [0, 0.98, 0.01], [], 0, 0.62);
    legs(f, { from: 0.3, part: PART.skin, top: 0.045, bottom: 0.042 });
    return f.build();
  },
  // salwar kameez: a long kameez over loose salwar, the orna across the
  // shoulders and down the back, a long plait.
  salwar() {
    const f = figure();
    head(f);
    f.box(0.07, 0.36, 0.05, PART.hair, [0, 1.38, -0.12], [0.12, 0, 0]);
    torso(f);
    f.tube(0.168, 0.245, 0.95, 0.5, PART.top, { depth: 0.72, sides: 9, open: true });
    // the orna: a band over both shoulders, its two ends down the back.
    f.tube(0.205, 0.215, 1.47, 1.38, PART.accent, { depth: 0.66, sides: 10, open: true });
    f.box(0.3, 0.42, 0.025, PART.accent, [0, 1.18, -0.125], [0.1, 0, 0]);
    arms(f, "long");
    legs(f, { from: 0.9, top: 0.082, bottom: 0.062 });
    return f.build();
  },
  // a long robe and a scarf over the head and shoulders.
  covered() {
    const f = figure();
    head(f, { hair: false });
    f.ball(0.122, PART.accent, [0, 1.6, -0.01], [1, 1.08, 1.06]);
    f.tube(0.13, 0.25, 1.56, 1.28, PART.accent, { depth: 0.8, sides: 10, open: true });
    f.tube(0.19, 0.27, 1.3, 0.1, PART.top, { depth: 0.7, sides: 10 });
    arms(f, "long");
    legs(f, { from: 0.4, top: 0.05, bottom: 0.05, part: PART.top });
    return f.build();
  },
  // a school uniform: white shirt, dark shorts or skirt, a satchel behind.
  // drawn smaller by the instance scale.
  school() {
    const f = figure();
    head(f);
    torso(f);
    f.tube(0.18, 0.2, 0.99, 0.66, PART.bottom, { depth: 0.72, sides: 8 });
    f.box(0.3, 0.36, 0.14, PART.accent, [0, 1.18, -0.18]);
    for (const side of [-1, 1]) f.box(0.03, 0.4, 0.03, PART.accent, [side * 0.12, 1.3, -0.08], [0.4, 0, 0]);
    arms(f);
    legs(f, { from: 0.68, part: PART.skin, top: 0.05, bottom: 0.045 });
    return f.build();
  },
  // a panjabi to the knees over pyjama trousers and a white tupi cap.
  panjabi() {
    const f = figure();
    head(f, { cap: true });
    torso(f);
    f.tube(0.168, 0.215, 0.95, 0.45, PART.top, { depth: 0.7, sides: 9, open: true });
    arms(f, "long");
    legs(f, { from: 0.9, top: 0.07, bottom: 0.055 });
    return f.build();
  },
};
export const OUTFIT_NAMES = Object.keys(OUTFITS);

// how far legs and arms swing, in radians, for a full stride in each outfit.
export const STRIDE = { shirt: 0.46, lungi: 0.24, salwar: 0.32, covered: 0.16, school: 0.5, panjabi: 0.32 };

const hex = (list) => list.map((value) => new T.Color(value));
export const PALETTES = {
  skin: hex([0x8a5a3c, 0x7a4b30, 0x9b6a48, 0x6e4128, 0xa87850, 0x5f3a24, 0x93603f]),
  shirt: hex([0xf2efe6, 0xa9c4e0, 0x5b7fa8, 0x8a3b2d, 0x6b7f3a, 0xd9c79a, 0x3b3f45, 0xe0e0d8, 0x2f6b8f, 0xc9a227, 0xb5463c]),
  trousers: hex([0x2d3943, 0x3f3a33, 0x4a4f57, 0x1e2429, 0x6e644d, 0x23324a]),
  lungi: hex([0x1f4d63, 0x2b6e4f, 0x5a2a5e, 0x7a2430, 0x2a3f7a, 0x3d6b48, 0x4b3b6e, 0x6b4a2a]),
  vest: hex([0xf2efe6, 0xe8e2d2, 0x8fa8c0, 0xc0563b, 0x6b7f3a, 0x9a7b4f]),
  kameez: hex([0xe0388f, 0x14a3a0, 0xf6c312, 0xf28c1b, 0x8a1c3c, 0x6a2a9c, 0x2b9e5a, 0xd7263d, 0x3d78c4, 0xf4b6c2]),
  salwar: hex([0xf2efe6, 0x1e2429, 0x8a1c3c, 0xe8d6b0, 0x2b2b4a, 0x14a3a0]),
  robe: hex([0x141414, 0x1d2233, 0x3a1c24, 0x2e2620, 0x24323a]),
  scarf: hex([0x141414, 0x2a2a3a, 0x5a3a4a, 0xc9b8a8, 0x1f3f3a]),
  uniform: hex([0x1d2c52, 0x1f4d35, 0x4a4f57]),
  satchel: hex([0x2f6fbf, 0xd7263d, 0x1f9d55, 0xf6c312, 0x6a2a9c]),
  panjabi: hex([0xf4f1e6, 0xe8e2d2, 0xd9e4ec, 0xc9c0a8, 0xb9d3c4]),
  shoes: hex([0x1e232b, 0x45312a, 0x2a1d18]),
};
const white = new T.Color(0xf4f4ef);
const from = (list, seed, salt) => list[Math.floor(hash(seed, salt) * list.length)];

// skin, top, bottom and accent colours for one person.
export function clothe(outfit, seed) {
  const skin = from(PALETTES.skin, seed, 1);
  switch (outfit) {
    case "lungi":
      return [skin, from(hash(seed, 9) < 0.5 ? PALETTES.vest : PALETTES.shirt, seed, 2), from(PALETTES.lungi, seed, 3), skin];
    case "salwar": {
      const top = Math.floor(hash(seed, 2) * PALETTES.kameez.length);
      const orna = (top + 1 + Math.floor(hash(seed, 4) * (PALETTES.kameez.length - 1))) % PALETTES.kameez.length;
      return [skin, PALETTES.kameez[top], from(PALETTES.salwar, seed, 3), PALETTES.kameez[orna]];
    }
    case "covered":
      return [skin, from(PALETTES.robe, seed, 2), from(PALETTES.robe, seed, 3), from(PALETTES.scarf, seed, 4)];
    case "school":
      return [skin, white, from(PALETTES.uniform, seed, 3), from(PALETTES.satchel, seed, 4)];
    case "panjabi":
      return [skin, from(PALETTES.panjabi, seed, 2), white, white];
    default:
      return [skin, from(PALETTES.shirt, seed, 2), from(PALETTES.trousers, seed, 3), skin];
  }
}

// outfit shares on the street. school uniforms only in school hours, and
// more panjabis and tupis near a mosque.
export function outfitFor(seed, hour = 15, near = "") {
  const school = hour >= 6.5 && hour < 17;
  const w = {
    shirt: 0.36,
    lungi: 0.2,
    salwar: 0.16,
    covered: 0.1,
    school: school ? 0.08 : 0,
    panjabi: near === "mosque" ? 0.32 : 0.1,
  };
  let total = 0;
  for (const k in w) total += w[k];
  let h = hash(seed, 23) * total;
  for (const k in w) {
    h -= w[k];
    if (h < 0) return k;
  }
  return "shirt";
}

// standard shading with the colours and limb swing added in the vertex shader.
export function crowdMaterial() {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.4 });
  const time = { value: 0 };
  material.userData.time = time;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float part;
attribute float limb;
attribute vec3 aSkin;
attribute vec3 aTop;
attribute vec3 aBottom;
attribute vec3 aAccent;
attribute vec3 aWalk;
uniform float uTime;`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `float swing = 0.0, pivot = 0.0;
if (abs(limb) > 0.5) {
  bool arm = abs(limb) > 1.5;
  pivot = arm ? ${PIVOT.shoulder.toFixed(2)} : ${PIVOT.hip.toFixed(2)};
  swing = sin(aWalk.x + uTime * aWalk.y) * aWalk.z * sign(limb) * (arm ? -0.7 : 1.0);
}
float swingC = cos(swing), swingS = sin(swing);
vec3 objectNormal = vec3(normal);
objectNormal.yz = mat2(swingC, swingS, -swingS, swingC) * objectNormal.yz;`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
if (swing != 0.0) {
  vec2 q = vec2(transformed.y - pivot, transformed.z);
  transformed.y = pivot + swingC * q.x - swingS * q.y;
  transformed.z = swingS * q.x + swingC * q.y;
}`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
vColor.rgb *= part < 0.5 ? aSkin : part < 1.5 ? vec3(0.06, 0.05, 0.045) : part < 2.5 ? aTop : part < 3.5 ? aBottom : part < 4.5 ? aAccent : vec3(0.13, 0.1, 0.085);`,
      );
  };
  material.customProgramCacheKey = () => "dhaka-crowd";
  return material;
}

// one instanced batch per outfit, plus attributes the shader reads.
export function crowdBatch(outfit, material, capacity) {
  const geometry = OUTFITS[outfit]();
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  // the deck's three.js bundle exports InstancedMesh but not its attribute
  // class; take it from the mesh's own instance matrix.
  const Instanced = mesh.instanceMatrix.constructor;
  for (const name of ["aSkin", "aTop", "aBottom", "aAccent", "aWalk"]) {
    const a = new Instanced(new Float32Array(capacity * 3), 3);
    a.setUsage(DYNAMIC);
    geometry.setAttribute(name, a);
  }
  mesh.instanceMatrix.setUsage(DYNAMIC);
  mesh.name = "crowd-" + outfit;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

// write one person into a batch: position, heading and scale, then colours
// and the walk cycle (phase, rate in radians a second, swing amplitude).
export function placeInstance(mesh, i, x, y, z, yaw, scale, colours, phase, rate, amplitude) {
  const m = mesh.instanceMatrix.array,
    c = Math.cos(yaw) * scale,
    s = Math.sin(yaw) * scale,
    o = i * 16;
  m[o] = c;
  m[o + 1] = 0;
  m[o + 2] = -s;
  m[o + 3] = 0;
  m[o + 4] = 0;
  m[o + 5] = scale;
  m[o + 6] = 0;
  m[o + 7] = 0;
  m[o + 8] = s;
  m[o + 9] = 0;
  m[o + 10] = c;
  m[o + 11] = 0;
  m[o + 12] = x;
  m[o + 13] = y;
  m[o + 14] = z;
  m[o + 15] = 1;
  const a = mesh.geometry.attributes;
  const names = ["aSkin", "aTop", "aBottom", "aAccent"];
  for (let k = 0; k < 4; k++) {
    const arr = a[names[k]].array;
    arr[i * 3] = colours[k].r;
    arr[i * 3 + 1] = colours[k].g;
    arr[i * 3 + 2] = colours[k].b;
  }
  const walk = a.aWalk.array;
  walk[i * 3] = phase;
  walk[i * 3 + 1] = rate;
  walk[i * 3 + 2] = amplitude;
}

// an open umbrella: an eight-panel canopy on a stick, tinted per instance.
export function umbrella() {
  const canopy = new T.CylinderGeometry(0.02, 0.52, 0.24, 8, 1, true).toNonIndexed();
  canopy.translate(0, 2.02, 0);
  const stick = new T.CylinderGeometry(0.012, 0.012, 0.95, 4).toNonIndexed();
  stick.translate(0, 1.5, 0);
  for (const g of [canopy, stick]) g.deleteAttribute("uv");
  const merged = T.mergeGeometries([canopy, stick]);
  canopy.dispose();
  stick.dispose();
  merged.computeVertexNormals();
  return merged;
}
export const UMBRELLAS = hex([0x141414, 0x1d2c52, 0x3a1c24, 0xd7263d, 0x2b6e4f, 0x6a2a9c, 0x2f6fbf, 0x141414]);
export { TAU };
