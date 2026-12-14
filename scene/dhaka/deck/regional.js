// dhaka beyond the detailed district: the regional layer's building boxes wear
// the facade kit's canvases (apartments with balconies and grills, older
// walk-ups with sunshades, office glazing, shop rows with shutters and boards),
// weathered and darkened where they meet the ground, with lit windows at night.
// near the camera the roofs carry water tanks and stair huts, and the streets
// carry utility poles and their cable bundles (wires.js). nothing here is
// imagery: every surface is drawn from parameters (deck/facades.js).
//
// scene/editions/world/roads.js takes regionalCladding() for its boxes;
// world.js mounts regionalDressing() beside the roads.
import * as T from "./three.js";
import { canvasMap } from "./surfaces.js";
import { facadeAtlas } from "./facades.js";
import { mobile } from "./mobile.js";
import { dressRun, emptyRun, wireMaterials, wireMeshes, wireShapes } from "./wires.js";

// wall paint for the boxes, multiplied over near-white render: cream, off-white,
// pastel, sand, terracotta, grey; a few darker, older buildings.
export const COLOURS = [
  0xf1ece0, 0xe9dfc8, 0xe4d6bb, 0xf3efe6, 0xdcd3bf, 0xe6c9b6, 0xcfd9d6, 0xd9cfae, 0xc9c5bd, 0xd8b48e, 0xbf8a6a,
  0xb9b2a6, 0xe8dcc0, 0xd3d8c4, 0xa9a49a,
];

// the atlas: five regions of one canvas, as fractions (left, top, width, height).
// each holds the facade kit material's first four bays.
const REGIONS = [
  ["dk_resi", [0, 0, 0.5, 0.5], [0, 0, 1, 1]],
  ["dk_punch", [0.5, 0, 0.5, 0.5], [0, 0, 1, 1]],
  ["dk_office", [0, 0.5, 0.5, 0.5], [0, 0, 1, 1]],
  ["dk_shop", [0.5, 0.5, 0.5, 0.25], [0, 0, 0.5, 1]],
  ["dk_pilotis", [0.5, 0.75, 0.5, 0.25], [0, 0, 4 / 6, 1]],
];

function compose(which) {
  const size = mobile ? 512 : 1024;
  return canvasMap(size, size, (ctx) => {
    ctx.fillStyle = which === "map" ? "#ece8e0" : "#000";
    ctx.fillRect(0, 0, size, size);
    for (const [name, [x, y, w, h], [sx, sy, sw, sh]] of REGIONS) {
      const image = facadeAtlas(name)[which].image;
      ctx.drawImage(
        image,
        sx * image.width,
        sy * image.height,
        sw * image.width,
        sh * image.height,
        x * size,
        y * size,
        w * size,
        h * size,
      );
    }
  });
}

// shared by the vertex and fragment stages.
const common = /* glsl */ `
  varying vec4 vDk;     // along the wall (m), height above ground (m), building height, wall length
  varying vec4 vDkType; // type (0 apartments, 1 walk-up, 2 office), shops, row offset, seed
  varying float vDkFace; // 1 on a wall, 0 on the roof
  float dkHash(float n) { return fract(sin(n) * 43758.5453); }
  float dkNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    float a = dkHash(dot(i, vec2(1., 57.))), b = dkHash(dot(i + vec2(1., 0.), vec2(1., 57.)));
    float c = dkHash(dot(i + vec2(0., 1.), vec2(1., 57.))), d = dkHash(dot(i + vec2(1., 1.), vec2(1., 57.)));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
`;

const vertex = /* glsl */ `
  #include <uv_vertex>
  {
    vec3 dims = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    float base = max(2., .1 * max(dims.x, dims.z));
    float tall = dims.y - base;
    vec2 at = instanceMatrix[3].xz;
    float seed = dkHash(dot(floor(at * 4.), vec2(12.9898, 78.233)));
    float pick = dkHash(seed * 91.7 + 3.1), shops = dkHash(seed * 37.3 + 9.4), row = floor(dkHash(seed * 17.9) * 4.);
    float type = 1.;
    if (tall >= 45.) type = pick < .6 ? 2. : 0.;
    else if (tall >= 20.) type = pick < .62 ? 0. : pick < .78 ? 2. : 1.;
    else if (tall >= 8.) type = pick < .55 ? 0. : 1.;
    // most low and mid-rise blocks on these streets keep shops on the ground floor.
    float shop = step(shops, tall < 8. ? .78 : type == 2. ? .5 : .62);
    bool side = abs(normal.x) > .5;
    float wall = side ? dims.z : dims.x;
    float along = (side ? position.z * sign(normal.x) : -position.x * sign(normal.z)) * wall + wall * .5;
    vDk = vec4(along, (position.y + .5) * dims.y - base, tall, wall);
    vDkType = vec4(type, shop, row, seed);
    vDkFace = abs(normal.y) > .5 ? 0. : 1.;
  }
`;

const fragment = /* glsl */ `
  vec4 dkTexel = vec4(1.);
  vec4 dkLit = vec4(0.);
  float dkGlass = 0.;
  {
    float type = vDkType.x, above = vDk.y, tall = vDk.z;
    float bay = type == 2. ? 2. : type == 1. ? 3.2 : 3.;
    float storey = type == 2. ? 3.8 : type == 1. ? 3. : 3.1;
    float ground = 3.6;
    vec4 region;
    vec2 grid;   // bays across, storeys up
    vec2 count;  // bays and storeys in one repeat of the region
    if (above < ground) {
      region = vDkType.y > .5 ? vec4(.5, .5, .5, .25) : vec4(.5, .75, .5, .25);
      grid = vec2(vDk.x / (vDkType.y > .5 ? 3.4 : 4.2), above / ground);
      count = vec2(4., 1.);
    } else {
      region = type == 2. ? vec4(0., .5, .5, .5) : type == 1. ? vec4(.5, 0., .5, .5) : vec4(0., 0., .5, .5);
      grid = vec2(vDk.x / bay, (above - ground) / storey + vDkType.z);
      count = vec2(4., 4.);
    }
    vec2 cell = fract(grid / count);
    vec2 uv = region.xy + vec2(cell.x, 1. - cell.y) * region.zw;
    vec2 scale = region.zw / count;
    vec2 gx = dFdx(grid) * scale * vec2(1., -1.), gy = dFdy(grid) * scale * vec2(1., -1.);
    bool plain = vDkFace < .5 || tall - above < .9;
    if (!plain) {
      dkTexel = textureGrad(map, uv, gx, gy);
      dkLit = textureGrad(emissiveMap, uv, gx, gy);
      dkGlass = smoothstep(.01, .07, dkTexel.b - dkTexel.r) * (1. - step(.6, dkTexel.g));
    }
    // weather: broad damp patches, rain streaks under the parapet and the sills,
    // a dark splash band where the street meets the wall.
    float seed = vDkType.w * 173.;
    float damp = dkNoise(vec2(vDk.x * .18, above * .07) + seed);
    float streak = dkHash(floor(vDk.x * 1.6) + seed);
    float runs = step(.7, streak) * (.5 + .5 * dkNoise(vec2(vDk.x * 3., above * .3)));
    float weather = 1. - .22 * smoothstep(.45, .95, damp) - .12 * runs * smoothstep(tall - 6., tall, above + 3.);
    // ambient occlusion: the foot of the wall, the corners and under the parapet.
    float edge = min(vDk.x, vDk.w - vDk.x);
    float ao = mix(.58, 1., smoothstep(0., 2.6, above)) * mix(.8, 1., smoothstep(0., .9, edge));
    if (vDkFace < .5) {
      // the roof: grey concrete with damp stains and a darker rim.
      float stain = dkNoise(vMapUv * 40. + seed);
      dkTexel = vec4(vec3(.64, .62, .58) * (.78 + .3 * stain), 1.);
      ao = 1.;
      weather = 1.;
    } else if (plain) {
      dkTexel = vec4(vec3(.92, .9, .87), 1.);
    }
    dkTexel.rgb *= weather * ao;
  }
  diffuseColor *= dkTexel;
`;

// a shared program: the instanced boxes of scene/editions/world/roads.js.
export function regionalCladding() {
  const map = compose("map"),
    lit = compose("lit");
  map.wrapS = map.wrapT = lit.wrapS = lit.wrapT = T.ClampToEdgeWrapping;
  const night = { value: 0 };
  const material = new T.MeshStandardMaterial({
    map,
    emissiveMap: lit,
    emissive: 0xffffff,
    emissiveIntensity: 1,
    roughness: 0.88,
    metalness: 0.02,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.dkNight = night;
    shader.vertexShader = common + shader.vertexShader.replace("#include <uv_vertex>", vertex);
    shader.fragmentShader = ("uniform float dkNight;\n" + common + shader.fragmentShader)
      .replace("#include <map_fragment>", fragment)
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .3, dkGlass);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        // windows light up at night (dkNight), the shop rows a little before.
        "totalEmissiveRadiance = dkLit.rgb * dkNight * 1.35;",
      );
  };
  material.customProgramCacheKey = () => "dhaka-regional-cladding";
  return { material, windows: night, colors: COLOURS };
}

// ------------------------------------------------------------------ roofs and wires

const RING = 1;
const POLE_SPACING = 31;
const POLE_ROAD = 12;
const SLICE = 3;

function hash(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function roofShapes() {
  const tank = new T.CylinderGeometry(0.62, 0.62, 1.35, 10).translate(0, 0.95, 0);
  const stand = new T.BoxGeometry(1.5, 0.28, 1.5).translate(0, 0.14, 0);
  for (const g of [tank, stand]) g.deleteAttribute("uv");
  return {
    tank: T.mergeGeometries([tank, stand]),
    hut: new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  };
}

const TANKS = [0x1c1c1c, 0x1c1c1c, 0x232323, 0x2f5fa0, 0xe8e8e4, 0x9a7a4a];

// the roofs of a chunk's boxes: [x, y, z, angle, sx, sy, sz, colour] for tanks and huts.
function roofItems(blocks, height) {
  const tanks = [],
    huts = [];
  for (const [x, z, w, d, h, angle] of blocks) {
    if (h < 7 || w * d < 50 || w < 5 || d < 5) continue;
    const r = hash(x, z);
    const top = height(x, z) + h;
    const c = Math.cos(-angle),
      s = Math.sin(-angle);
    const put = (u, v) => [x + u * c + v * s, z - u * s + v * c];
    // a stair hut over the stair core, then one to three tanks beside it.
    if (h >= 9 && r < 0.8) {
      const [hx, hz] = put((r - 0.5) * w * 0.4, -d * 0.22);
      huts.push([hx, top, hz, -angle, 2.6, 2.5 + r, 3.1, 0xd9d4c8]);
    }
    const count = 1 + Math.floor(hash(z, x) * (w * d > 300 ? 3 : 2));
    for (let k = 0; k < count; k++) {
      const [tx, tz] = put((hash(x + k, z) - 0.5) * (w - 3), d * 0.18 + (hash(z, x + k) - 0.5) * (d * 0.4));
      tanks.push([tx, top, tz, 0, 1, 1, 1, TANKS[Math.floor(hash(x * 3 + k, z) * TANKS.length)]]);
    }
  }
  return { tanks, huts };
}

// whether (x, z) stands in (or within half a metre of) one of the boxes.
function inside(blocks, x, z) {
  for (const [bx, bz, w, d, , angle] of blocks) {
    const dx = x - bx,
      dz = z - bz;
    if (dx * dx + dz * dz > (w + d) * (w + d) * 0.25 + 4) continue;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    if (Math.abs(dx * c - dz * s) < w / 2 + 0.5 && Math.abs(dx * s + dz * c) < d / 2 + 0.5) return true;
  }
  return false;
}

// poles along a chunk's local roads, one side each, every POLE_SPACING metres of
// the road's own length, so neighbouring chunks agree. returns dressRun runs.
function poleRuns(chunk, data, lengths, gap, cell, blocks) {
  const runs = new Map();
  const roads = data.roads;
  for (let a = 0; a < chunk.refs.length; a += 2) {
    const r = chunk.refs[a],
      k = chunk.refs[a + 1];
    const [, width, layer, , p] = roads[r];
    if (width >= POLE_ROAD || layer) continue;
    let cum = lengths.get(r);
    if (!cum) {
      cum = new Float32Array(p.length / 2);
      for (let i = 2; i < p.length; i += 2) cum[i / 2] = cum[i / 2 - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
      lengths.set(r, cum);
    }
    const s0 = cum[k / 2],
      s1 = cum[k / 2 + 1];
    if (s1 - s0 < 0.5) continue;
    const dx = (p[k + 2] - p[k]) / (s1 - s0),
      dz = (p[k + 3] - p[k + 1]) / (s1 - s0);
    const side = r % 2 ? 1 : -1;
    const offset = width / 2 + 1.25;
    for (let s = Math.ceil(s0 / POLE_SPACING) * POLE_SPACING; s < s1; s += POLE_SPACING) {
      const t = s - s0;
      const x = p[k] + dx * t - dz * offset * side,
        z = p[k + 1] + dz * t + dx * offset * side;
      if (gap(x, z) < 8 || inside(blocks, x, z)) continue;
      // keep the pole off the corners of crossings: not within 9 m of either end of a segment.
      if (t < 9 && k > 0) continue;
      if (s1 - s < 9 && k + 4 < p.length) continue;
      if (!runs.has(r)) runs.set(r, []);
      runs.get(r).push([s, x, z]);
    }
  }
  const out = [];
  for (const list of runs.values()) {
    list.sort((u, v) => u[0] - v[0]);
    let run = [];
    for (const [s, x, z] of list) {
      const last = run.at(-1);
      if (last && s - last[0] > POLE_SPACING * 1.6) {
        if (run.length > 1) out.push(run);
        run = [];
      }
      run.push([s, x, z]);
    }
    if (run.length > 1) out.push(run);
  }
  // service drops to the box nearest a pole, on the wall facing it.
  return out.map((run) => {
    const points = run.flatMap(([, x, z]) => [x, z]);
    const drops = [];
    run.forEach(([s, x, z], i) => {
      if (hash(x, z) > 0.4) return;
      let best = null,
        bestD = 16;
      for (const b of blocks) {
        const d = Math.hypot(b[0] - x, b[1] - z) - Math.min(b[2], b[3]) / 2;
        if (d < bestD && b[4] > 5) {
          bestD = d;
          best = b;
        }
      }
      if (!best) return;
      const [bx, bz, w, d, h, angle] = best;
      // the point on the box's outline toward the pole.
      const c = Math.cos(angle),
        sn = Math.sin(angle);
      const lx = (x - bx) * c - (z - bz) * sn,
        lz = (x - bx) * sn + (z - bz) * c;
      const k = Math.min(w / 2 / Math.max(Math.abs(lx), 1e-3), d / 2 / Math.max(Math.abs(lz), 1e-3));
      if (k >= 1) return;
      const ux = lx * k * 1.01,
        uz = lz * k * 1.01;
      const wx = bx + ux * c + uz * sn,
        wz = bz - ux * sn + uz * c;
      drops.push([i, wx, Math.min(h - 1, 3.6 + hash(z, x) * 4), wz]);
    });
    return [points, drops];
  });
}

export function regionalDressing({ scene, data, height, roads }) {
  const group = new T.Group();
  group.name = "dhaka-regional-dressing";
  group.matrixAutoUpdate = false;
  scene.add(group);
  const shapes = { ...roofShapes(), ...wireShapes() };
  const wired = wireMaterials();
  const materials = {
    tank: new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.05 }),
    hut: new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
  };
  const built = new Map();
  const lengths = new Map();
  const tile = 560;
  const cellOf = (v) => Math.floor(v / tile);
  const o = new T.Object3D(),
    tint = new T.Color();

  function instanced(key, items) {
    const mesh = new T.InstancedMesh(shapes[key], materials[key], items.length);
    items.forEach(([x, y, z, angle, sx, sy, sz, colour], i) => {
      o.position.set(x, y, z);
      o.rotation.set(0, angle, 0);
      o.scale.set(sx, sy, sz);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, tint.set(colour));
    });
    // rooftop shadows fall on the roof alone: not worth a second pass.
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    return mesh;
  }

  function build(chunk) {
    const meshes = [];
    const blocks = chunk.blocks.filter((b) => !b.custom);
    const { tanks, huts } = roofItems(blocks, height);
    if (tanks.length) meshes.push(instanced("tank", tanks));
    if (huts.length) meshes.push(instanced("hut", huts));
    if (chunk.refs.length) {
      const out = emptyRun();
      for (const [points, drops] of poleRuns(chunk, data, lengths, roads.gap, cellOf, blocks)) dressRun(points, drops, out);
      // regional streets sit at the terrain's height; dhaka's plain is flat.
      meshes.push(...wireMeshes(out, shapes, wired));
    }
    for (const mesh of meshes) group.add(mesh);
    return meshes;
  }

  function free(meshes) {
    for (const mesh of meshes) {
      group.remove(mesh);
      if (mesh.userData.wires) mesh.geometry.dispose();
      else mesh.dispose();
    }
  }

  return {
    update(p, flight) {
      const high = flight && flight.y - height(p.x, p.z) > 260;
      group.visible = !high;
      if (high) return;
      const i = cellOf(p.x),
        j = cellOf(p.z);
      for (const [id, entry] of built) {
        if (Math.max(Math.abs(entry.i - i), Math.abs(entry.j - j)) > RING + 1) {
          free(entry.meshes);
          built.delete(id);
        }
      }
      const deadline = performance.now() + SLICE;
      for (let n = 0; n <= RING; n++)
        for (let a = i - n; a <= i + n; a++)
          for (let b = j - n; b <= j + n; b++) {
            if (Math.max(Math.abs(a - i), Math.abs(b - j)) !== n) continue;
            const id = a * 4096 + b;
            if (built.has(id)) continue;
            const chunk = roads.chunks.get(id);
            if (!chunk) {
              built.set(id, { i: a, j: b, meshes: [] });
              continue;
            }
            built.set(id, { i: a, j: b, meshes: build(chunk) });
            // one chunk a frame, and none past the slice.
            return;
          }
      void deadline;
    },
    dispose() {
      for (const entry of built.values()) free(entry.meshes);
      built.clear();
      scene.remove(group);
      for (const shape of Object.values(shapes)) shape.dispose();
      for (const material of [...Object.values(materials), ...Object.values(wired)]) material.dispose();
    },
  };
}
