// the bottom of the lake: a glass-bottomed diving bell lowered from the noka
// onto the bed of hatirjheel, gulshan or banani lake. murky green-brown water,
// depth fog, shafts of light, caustics rippling on the silt, drifting motes,
// waving weeds, small fish, and what a city's lake keeps: an old rickshaw
// wheel, bottles, a tyre, pipes, a sunken noka and the footings of the bridge
// piers overhead. all procedural and original, built only when the player
// dives (noka.js imports this module then) and freed on surfacing. a ride, not
// a fight: the bell follows a slow tour, W/A/S/D and R/F take the controls,
// drag looks around, and Esc or V surfaces at any time.
import * as T from "./three.js";

// a small seeded generator, so the same dive spot lays out the same bed.
function random(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// smooth value noise for the silt's ripples and hummocks.
function noise2(seed) {
  const r = random(seed);
  const grid = new Float32Array(33 * 33).map(() => r());
  const at = (i, j) => grid[(((i % 32) + 32) % 32) * 33 + (((j % 32) + 32) % 32)];
  return (x, z) => {
    const i = Math.floor(x),
      j = Math.floor(z);
    const u = x - i,
      v = z - j;
    const s = (t) => t * t * (3 - 2 * t);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * s(u);
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s(u);
    return a + (b - a) * s(v);
  };
}

const PATCH = 150; // metres across the modelled bed
const REACH = 58; // how far from the drop the bell may roam

export function createUnderwater({ view, seed = 1, depth = 3, heading = 0, piers = [], place = "the lake", hour = 15, wreck = null, swim = false, onSurface }) {
  const rand = random(seed);
  const height = noise2(seed + 7);
  const scene = new T.Scene();
  // the bed lies at the shared water query's depth (water-physics.js) under
  // the drop, rising and falling a little in its hummocks across the patch.
  const D = Math.max(1.8, depth);
  const day = Math.max(0.12, Math.min(1, Math.sin(((hour - 6) / 12) * Math.PI) * 1.3));
  const murk = new T.Color("#2f4229").multiplyScalar(0.45 + 0.55 * day);
  scene.background = murk;
  scene.fog = new T.FogExp2(murk, 0.085);
  // at dusk and night the bell's own lamp keeps the bed in view.
  scene.add(new T.HemisphereLight(new T.Color("#b7c98e").multiplyScalar(Math.max(day, 0.45)), "#3b3322", 0.75 + 0.7 * day));
  const sun = new T.DirectionalLight("#d8e6b0", 0.4 + 1.2 * day);
  sun.position.set(6, 30, 4);
  scene.add(sun);
  const camera = new T.PerspectiveCamera(62, 1, 0.08, 120);
  const time = { value: 0 };
  const disposables = [];
  const keep = (x) => (disposables.push(x), x);

  // ------------------------------------------------------------ the bed
  const bedAt = (x, z) => -D + (height(x * 0.06, z * 0.06) - 0.5) * 0.9 + (height(x * 0.31 + 40, z * 0.31) - 0.5) * 0.18;
  const bed = keep(new T.PlaneGeometry(PATCH, PATCH, 90, 90));
  bed.rotateX(-Math.PI / 2);
  {
    const p = bed.getAttribute("position");
    const colors = new Float32Array(p.count * 3);
    const silt = new T.Color("#5d5238"),
      dark = new T.Color("#3a3826"),
      sand = new T.Color("#7a6c4a"),
      c = new T.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i);
      p.setY(i, bedAt(x, z));
      const n = height(x * 0.2 + 9, z * 0.2);
      c.copy(silt).lerp(n > 0.55 ? sand : dark, Math.abs(n - 0.55) * 1.6);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    bed.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    bed.computeVertexNormals();
  }
  // caustics: bright wandering lines of focused sunlight on the silt.
  const caustic = (material, strength) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.uniforms.uCaustic = { value: strength };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCausticAt;")
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvCausticAt = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vCausticAt;
uniform float uTime;
uniform float uCaustic;
float causticAt(vec2 p, float t) {
  // soft dappled cells of focused light that wander with the surface.
  vec2 q = p * 1.5;
  float c = 0.0;
  for (int i = 0; i < 3; i++) {
    q = vec2(q.x + 0.7 * sin(q.y * 1.3 + t * 0.6), q.y + 0.7 * cos(q.x * 1.1 - t * 0.5));
    c += pow(0.5 + 0.5 * sin(q.x * 2.3) * sin(q.y * 2.3), 7.0);
  }
  return c * 0.7;
}`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.62, 0.7, 0.42) * causticAt(vCausticAt.xz, uTime) * uCaustic;",
        );
    };
  };
  const bedMaterial = keep(new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  caustic(bedMaterial, 0.18 + 0.32 * day);
  scene.add(new T.Mesh(bed, bedMaterial));

  // ------------------------------------------------- the lake's surface
  const surfaceMaterial = keep(
    new T.ShaderMaterial({
      uniforms: { uTime: time, uDay: { value: day } },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: "varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec2 vAt; uniform float uTime; uniform float uDay;
        void main() {
          float r = sin(vAt.x * 0.9 + uTime * 0.8) * sin(vAt.y * 1.1 - uTime * 0.6) + 0.5 * sin((vAt.x + vAt.y) * 2.3 + uTime * 1.4);
          float fade = clamp(1.0 - length(vAt) / 70.0, 0.0, 1.0);
          vec3 c = mix(vec3(0.3, 0.42, 0.26), vec3(0.78, 0.86, 0.6), 0.5 + 0.35 * r) * (0.35 + 0.75 * uDay);
          gl_FragColor = vec4(c, 0.85 * fade);
        }`,
    }),
  );
  const surfaceGeometry = keep(new T.PlaneGeometry(160, 160, 1, 1));
  const surface = new T.Mesh(surfaceGeometry, surfaceMaterial);
  surface.rotation.x = Math.PI / 2;
  surface.position.y = 0;
  scene.add(surface);

  // ------------------------------------------------------ light shafts
  const shaftMaterial = keep(
    new T.ShaderMaterial({
      uniforms: { uTime: time, uDay: { value: day } },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uDay;
        void main() {
          float edge = sin(vUv.x * 3.14159);
          float fall = pow(vUv.y, 1.6);
          float flicker = 0.75 + 0.25 * sin(uTime * 0.9 + vUv.x * 6.0);
          gl_FragColor = vec4(vec3(0.75, 0.85, 0.55) * edge * fall * flicker * 0.16 * uDay, 1.0);
        }`,
    }),
  );
  const shaftGeometry = keep(new T.CylinderGeometry(0.5, 1.6, 1, 10, 1, true));
  shaftGeometry.translate(0, -0.5, 0);
  const shafts = [];
  for (let i = 0; i < 9; i++) {
    const m = new T.Mesh(shaftGeometry, shaftMaterial);
    const x = (rand() - 0.5) * 60,
      z = (rand() - 0.5) * 60;
    m.position.set(x, 0, z);
    m.scale.set(0.8 + rand() * 1.6, D + 1, 0.8 + rand() * 1.6);
    m.rotation.set(0.25, rand() * 6, 0.12);
    m.userData.phase = rand() * 6;
    m.renderOrder = 3;
    scene.add(m);
    shafts.push(m);
  }

  // ---------------------------------------------------------- the weeds
  const blade = keep(new T.PlaneGeometry(0.06, 1, 1, 6));
  blade.translate(0, 0.5, 0);
  const weedMaterial = keep(new T.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, side: T.DoubleSide }));
  weedMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float root = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.4;
float bend = position.y * position.y;
transformed.x += sin(uTime * 1.1 + root) * 0.28 * bend;
transformed.z += cos(uTime * 0.8 + root * 1.3) * 0.18 * bend;`,
      );
  };
  const WEEDS = 560;
  const weeds = new T.InstancedMesh(blade, weedMaterial, WEEDS);
  {
    const o = new T.Object3D(),
      c = new T.Color();
    let n = 0;
    // weeds grow in beds of a few dozen blades.
    for (let bedIndex = 0; bedIndex < 16 && n < WEEDS; bedIndex++) {
      // the first beds grow near the drop, where the bell comes down.
      const spread = bedIndex < 6 ? 30 : 100;
      const cx = (rand() - 0.5) * spread,
        cz = (rand() - 0.5) * spread;
      for (let k = 0; k < 35 && n < WEEDS; k++, n++) {
        const x = cx + (rand() - 0.5) * 9,
          z = cz + (rand() - 0.5) * 9;
        o.position.set(x, bedAt(x, z) - 0.05, z);
        o.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI, (rand() - 0.5) * 0.3);
        o.scale.set(1 + rand(), 0.4 + rand() * Math.min(1.8, D * 0.35), 1);
        o.updateMatrix();
        weeds.setMatrixAt(n, o.matrix);
        weeds.setColorAt(n, c.set(rand() < 0.5 ? "#6f9a3a" : "#8fa042").multiplyScalar(0.9 + rand() * 0.5));
      }
    }
    weeds.count = n;
  }
  weeds.frustumCulled = false;
  scene.add(weeds);

  // pebbles, shells and clods of silt scattered over the whole bed.
  const PEBBLES = 900;
  const pebbleGeometry = keep(new T.SphereGeometry(1, 5, 3));
  const pebbles = new T.InstancedMesh(pebbleGeometry, keep(new T.MeshStandardMaterial({ color: "#ffffff", roughness: 1, flatShading: true })), PEBBLES);
  {
    const o = new T.Object3D(),
      c = new T.Color();
    for (let i = 0; i < PEBBLES; i++) {
      // half the pebbles lie within 20 m of the drop.
      const reach = i % 2 ? 40 : 120;
      const x = (rand() - 0.5) * reach,
        z = (rand() - 0.5) * reach;
      const r = 0.04 + rand() ** 3 * 0.35;
      o.position.set(x, bedAt(x, z) - r * 0.3, z);
      o.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      o.scale.set(r * (1 + rand()), r * 0.6, r);
      o.updateMatrix();
      pebbles.setMatrixAt(i, o.matrix);
      pebbles.setColorAt(i, c.set(["#4a4232", "#6b604a", "#3a3a2c", "#8a7f66", "#2f3324"][i % 5]));
    }
  }
  pebbles.frustumCulled = false;
  scene.add(pebbles);

  // ------------------------------------------------------- what sank
  const junk = new T.Group();
  scene.add(junk);
  const mat = (color, extra = {}) => keep(new T.MeshStandardMaterial({ color, roughness: 0.85, ...extra }));
  const geo = (g) => keep(g);
  const rust = mat("#6b4a2e", { metalness: 0.3 }),
    concrete = mat("#77786b"),
    algae = mat("#4c5a30"),
    rubber = mat("#1d1c1a", { roughness: 1 }),
    glassGreen = mat("#2f6b3a", { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.8 }),
    glassBrown = mat("#6b4218", { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.8 }),
    clay = mat("#8a5a3a");
  for (const m of [concrete, algae]) caustic(m, 0.12 + 0.2 * day);
  const sights = [];
  function settle(obj, x, z, sink = 0, tiltX = 0, tiltZ = 0, name = "") {
    obj.position.set(x, bedAt(x, z) - sink, z);
    obj.rotation.set(tiltX, rand() * Math.PI * 2, tiltZ);
    junk.add(obj);
    if (name) sights.push({ name, x, z });
    return obj;
  }
  const spot = (r0, r1) => {
    const a = rand() * Math.PI * 2,
      r = r0 + rand() * (r1 - r0);
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  // an old rickshaw wheel, spokes and all, lying in the silt.
  {
    const wheel = new T.Group();
    wheel.add(new T.Mesh(geo(new T.TorusGeometry(0.34, 0.03, 6, 22)), rust));
    wheel.add(new T.Mesh(geo(new T.TorusGeometry(0.37, 0.025, 5, 22)), rubber));
    const spoke = geo(new T.CylinderGeometry(0.005, 0.005, 0.66, 3));
    for (let i = 0; i < 18; i++) {
      const s = new T.Mesh(spoke, rust);
      s.rotation.z = (i / 18) * Math.PI;
      wheel.add(s);
    }
    const hub = new T.Mesh(geo(new T.CylinderGeometry(0.04, 0.04, 0.12, 8)), rust);
    hub.rotation.x = Math.PI / 2;
    wheel.add(hub);
    const holder = new T.Group();
    wheel.rotation.x = Math.PI / 2 - 0.25;
    holder.add(wheel);
    settle(holder, ...spot(3, 6), -0.08, 0, 0, "an old rickshaw wheel");
  }
  // bottles: green and brown glass, some upright, most fallen.
  {
    const body = geo(new T.CylinderGeometry(0.04, 0.045, 0.2, 8));
    body.translate(0, 0.1, 0);
    const neck = geo(new T.CylinderGeometry(0.013, 0.03, 0.09, 8));
    neck.translate(0, 0.245, 0);
    const [bx, bz] = spot(5, 9);
    for (let i = 0; i < 12; i++) {
      const b = new T.Group();
      const m = i % 3 ? glassGreen : glassBrown;
      b.add(new T.Mesh(body, m), new T.Mesh(neck, m));
      const fallen = rand() < 0.7;
      settle(b, bx + (rand() - 0.5) * 4, bz + (rand() - 0.5) * 4, fallen ? -0.03 : 0.02, fallen ? Math.PI / 2 : 0, 0, i ? "" : "bottles");
    }
  }
  // a tyre half sunk on its side.
  settle(new T.Mesh(geo(new T.TorusGeometry(0.32, 0.12, 8, 16)), rubber), ...spot(6, 11), 0.06, Math.PI / 2 - 0.3, 0.1, "a tyre");
  // drain pipes: two concrete, one iron, half buried across the bed.
  {
    const [px, pz] = spot(8, 13);
    for (let i = 0; i < 3; i++) {
      const pipe = new T.Mesh(geo(new T.CylinderGeometry(i < 2 ? 0.45 : 0.2, i < 2 ? 0.45 : 0.2, i < 2 ? 2.4 : 6, 12, 1, true)), i < 2 ? concrete : rust);
      const holder = new T.Group();
      pipe.rotation.z = Math.PI / 2;
      holder.add(pipe);
      settle(holder, px + i * 2.6, pz + (rand() - 0.5) * 3, i < 2 ? 0.2 : 0.08, 0, 0, i ? "" : "drain pipes");
    }
  }
  // a clay pot, cracked, and a tin plate.
  {
    const pot = new T.Mesh(geo(new T.SphereGeometry(0.22, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.7)), clay);
    settle(pot, ...spot(4, 12), -0.05, 0.6, 0.3);
    settle(new T.Mesh(geo(new T.CylinderGeometry(0.16, 0.12, 0.03, 12)), rust), ...spot(4, 12), 0, 0.1, 0);
  }
  // a sunken noka, tarred hull gone green, settled on its side in the silt.
  if (wreck) {
    const hull = new T.Mesh(wreck, mat("#7f8a66", { vertexColors: true, roughness: 1, side: T.DoubleSide }));
    const holder = new T.Group();
    hull.rotation.set(0.05, 0, 0.42);
    holder.add(hull);
    const [wx, wz] = spot(9, 14);
    settle(holder, wx, wz, 0.32, 0, 0, "a sunken noka");
  }
  // the bridge piers overhead stand on square footings, the columns furred
  // with algae; with none in reach, an old footing from a works long gone.
  {
    const column = geo(new T.CylinderGeometry(1, 1, 1, 14));
    column.translate(0, 0.5, 0);
    const footing = geo(new T.BoxGeometry(3.2, 0.9, 3.2));
    footing.translate(0, 0.45, 0);
    const list = piers.length ? piers : [{ x: spot(11, 15)[0], z: spot(11, 15)[1], r: 0.9, old: true }];
    // pier offsets are world metres from the drop, the dive's own frame.
    for (const [i, p] of list.entries()) {
      const { x, z } = p;
      if (Math.hypot(x, z) > REACH + 10) continue;
      const g = new T.Group();
      const f = new T.Mesh(footing, concrete);
      f.position.y = -0.3;
      g.add(f);
      if (!p.old) {
        const c = new T.Mesh(column, algae);
        c.scale.set(p.r, D + 1, p.r);
        c.position.y = 0.5;
        g.add(c);
      }
      g.position.set(x, bedAt(x, z), z);
      junk.add(g);
      sights.push({ name: p.old ? "an old pier footing" : "a bridge pier's footing", x, z });
      if (i > 6) break;
    }
  }

  // ------------------------------------------------------------- fish
  const fishGeometry = (() => {
    const body = new T.SphereGeometry(1, 8, 6);
    body.scale(0.06, 0.09, 0.26);
    const tail = new T.BufferGeometry();
    tail.setAttribute("position", new T.Float32BufferAttribute([0, 0, -0.22, 0, 0.1, -0.4, 0, -0.1, -0.4], 3));
    tail.computeVertexNormals();
    const merged = mergeTwo(body, tail);
    body.dispose();
    tail.dispose();
    return keep(merged);
  })();
  const FISH = 36;
  const fishMaterial = mat("#ffffff", { roughness: 0.4, metalness: 0.5, side: T.DoubleSide });
  const fish = new T.InstancedMesh(fishGeometry, fishMaterial, FISH);
  fish.frustumCulled = false;
  const schools = [0, 1, 2].map(() => ({ x: (rand() - 0.5) * 40, z: (rand() - 0.5) * 40, r: 4 + rand() * 6, speed: (0.25 + rand() * 0.2) * (rand() < 0.5 ? -1 : 1), y: 0.6 + rand() * 1.4 }));
  const members = [];
  for (let i = 0; i < FISH; i++) {
    const s = schools[i % 3];
    members.push({ s, a: rand() * Math.PI * 2, dr: (rand() - 0.5) * 2.2, dy: (rand() - 0.5) * 0.8, w: rand() * 6, scale: 0.7 + rand() * 0.7 });
    fish.setColorAt(i, new T.Color(i % 3 === 0 ? "#9aa59a" : i % 3 === 1 ? "#7b8452" : "#b6b7a6"));
  }
  scene.add(fish);

  // ---------------------------------------------------- floating motes
  const MOTES = 900;
  const start = new Float32Array(MOTES * 3);
  for (let i = 0; i < MOTES; i++) start.set([(rand() - 0.5) * 24, -rand() * D, (rand() - 0.5) * 24], i * 3);
  const moteGeometry = keep(new T.BufferGeometry());
  moteGeometry.setAttribute("position", new T.Float32BufferAttribute(start, 3));
  const motePositions = moteGeometry.getAttribute("position").array;
  // small soft motes that fade with distance, in place of fog.
  const moteMaterial = keep(
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying float vFar; void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFar = -mv.z;
        gl_PointSize = clamp(42.0 / max(0.2, -mv.z), 1.0, 9.0);
        gl_Position = projectionMatrix * mv;
      }`,
      fragmentShader: `varying float vFar; void main() {
        vec2 d = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.1, length(d)) * clamp(1.0 - vFar / 14.0, 0.0, 1.0);
        gl_FragColor = vec4(0.79, 0.78, 0.64, a * 0.7);
      }`,
    }),
  );
  const motes = new T.Points(moteGeometry, moteMaterial);
  motes.frustumCulled = false;
  scene.add(motes);


  // ------------------------------------------------------- the overlay
  const overlay = document.createElement("div");
  // from a noka the view is the bell's porthole; a swimmer's guided dive
  // looks through a mask.
  overlay.className = "dhaka-dive" + (swim ? " dive-swim" : "");
  overlay.innerHTML = `
    <div class="dive-porthole" aria-hidden="true"></div>
    <section class="dive-hud" aria-label="Lakebed">
      <p class="dive-what">${swim ? "Guided dive · ডুব" : "Glass-bottomed bell · কাঁচের ঘণ্টা"}</p>
      <p class="dive-where"></p>
      <p class="dive-sight" aria-live="polite"></p>
      <p class="dive-keys">W/A/S/D move · R/F up/down · drag to look · <button type="button" class="dive-up">Surface · Esc <span lang="bn">ভেসে উঠুন</span></button></p>
    </section>`;
  view.append(overlay);
  overlay.querySelector(".dive-up").addEventListener("click", () => onSurface?.());
  view.dataset.dive = "descending";

  // -------------------------------------------------------- the ride
  // the tour visits each sight in turn; keys take over until they rest.
  const tour = [{ x: 0, z: 0 }, ...sights].map((s) => ({ ...s }));
  const bell = { x: 0, y: -0.6, z: 0, yaw: heading, pitch: -0.16, vx: 0, vz: 0, vy: 0 };
  const keys = new Set();
  let leg = 1,
    idle = 99,
    clock = 0,
    lookYaw = 0,
    lookPitch = 0,
    sightShown = "";
  const where = overlay.querySelector(".dive-where"),
    sightLine = overlay.querySelector(".dive-sight");
  const fishDummy = new T.Object3D();
  const size = new T.Vector2();

  function step(dt) {
    clock += dt;
    time.value = clock;
    const manual = ["KeyW", "KeyS", "KeyA", "KeyD", "KeyR", "KeyF", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].some((k) => keys.has(k));
    idle = manual ? 0 : idle + dt;
    const floor = bedAt(bell.x, bell.z) + 1.1;
    if (clock < 3.2) {
      // the descent: down through the green light onto the bed.
      bell.y += (floor + 0.7 - bell.y) * Math.min(1, dt * 1.1);
    } else if (manual || idle < 6) {
      const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      const turn = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      const up = (keys.has("KeyR") ? 1 : 0) - (keys.has("KeyF") ? 1 : 0);
      bell.yaw -= turn * dt * 0.9;
      bell.vx += (Math.sin(bell.yaw) * f * 1.4 - bell.vx) * Math.min(1, dt * 1.5);
      bell.vz += (Math.cos(bell.yaw) * f * 1.4 - bell.vz) * Math.min(1, dt * 1.5);
      bell.vy += (up * 0.8 - bell.vy) * Math.min(1, dt * 2);
    } else {
      // the tour: glide toward the next sight, slow and low.
      const target = tour[leg % tour.length];
      const dx = target.x - bell.x,
        dz = target.z - bell.z;
      const d = Math.hypot(dx, dz);
      if (d < 3.2) leg++;
      const want = Math.atan2(dx, dz);
      let turn = want - bell.yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      bell.yaw += turn * Math.min(1, dt * 0.8);
      const speed = Math.min(0.9, d * 0.25);
      bell.vx += (Math.sin(bell.yaw) * speed - bell.vx) * Math.min(1, dt);
      bell.vz += (Math.cos(bell.yaw) * speed - bell.vz) * Math.min(1, dt);
      bell.vy += ((floor + 0.4 - bell.y) * 0.5 - bell.vy) * Math.min(1, dt);
    }
    if (clock >= 3.2) {
      bell.x += bell.vx * dt;
      bell.z += bell.vz * dt;
      bell.y += bell.vy * dt;
    }
    // stay in the modelled water: off the bed, under the surface, near the drop.
    const r = Math.hypot(bell.x, bell.z);
    if (r > REACH) {
      bell.x *= REACH / r;
      bell.z *= REACH / r;
    }
    bell.y = Math.max(bedAt(bell.x, bell.z) + 0.7, Math.min(-0.5, bell.y));
    // the camera looks out of the bell, a little down toward the bed.
    const yaw = bell.yaw + lookYaw,
      pitch = Math.max(-1.2, Math.min(0.9, bell.pitch + lookPitch + Math.sin(clock * 0.6) * 0.02));
    camera.position.set(bell.x, bell.y + Math.sin(clock * 0.9) * 0.04, bell.z);
    camera.lookAt(bell.x + Math.sin(yaw) * Math.cos(pitch), bell.y + Math.sin(pitch), bell.z + Math.cos(yaw) * Math.cos(pitch));
    for (const [i, s] of shafts.entries()) s.rotation.y += Math.sin(clock * 0.2 + i) * dt * 0.02;
    // fish circle their school's centre, each at its own depth and wiggle.
    for (const [i, m] of members.entries()) {
      m.a += (m.s.speed / m.s.r) * dt * (1 + 0.15 * Math.sin(clock + m.w));
      const r = m.s.r + m.dr;
      const x = m.s.x + Math.cos(m.a) * r,
        z = m.s.z + Math.sin(m.a) * r;
      const dir = m.s.speed > 0 ? 1 : -1;
      fishDummy.position.set(x, bedAt(x, z) + m.s.y + m.dy + Math.sin(clock * 0.7 + m.w) * 0.15, z);
      fishDummy.rotation.set(0, Math.atan2(-Math.sin(m.a) * dir, Math.cos(m.a) * dir) + Math.sin(clock * 9 + m.w) * 0.12, 0);
      fishDummy.scale.setScalar(m.scale);
      fishDummy.updateMatrix();
      fish.setMatrixAt(i, fishDummy.matrix);
    }
    fish.instanceMatrix.needsUpdate = true;
    // motes drift with the slow current and wrap around the bell.
    for (let i = 0; i < MOTES; i++) {
      let x = motePositions[i * 3] + dt * 0.05,
        y = motePositions[i * 3 + 1] + Math.sin(clock * 0.5 + i) * dt * 0.02,
        z = motePositions[i * 3 + 2] + dt * 0.02;
      if (x - bell.x > 12) x -= 24;
      if (x - bell.x < -12) x += 24;
      if (z - bell.z > 12) z -= 24;
      if (z - bell.z < -12) z += 24;
      motePositions[i * 3] = x;
      motePositions[i * 3 + 1] = y;
      motePositions[i * 3 + 2] = z;
    }
    moteGeometry.attributes.position.needsUpdate = true;
    // the hud: depth below the surface and the nearest sight.
    const below = -bell.y;
    let sight = "";
    for (const s of sights) if (Math.hypot(s.x - bell.x, s.z - bell.z) < 6) sight = s.name;
    const text = `${place} · ${below.toFixed(1)} m down · bed at ${(-bedAt(bell.x, bell.z)).toFixed(1)} m`;
    if (where.textContent !== text) where.textContent = text;
    if (sight !== sightShown) {
      sightShown = sight;
      sightLine.textContent = sight ? "Below: " + sight : "";
    }
    const state = clock < 3.2 ? "descending" : manual || idle < 6 ? "exploring" : "touring";
    if (view.dataset.dive !== state) view.dataset.dive = state;
  }

  return {
    camera,
    scene,
    sights,
    render(renderer, dt) {
      step(Math.min(0.05, dt));
      renderer.getSize(size);
      const aspect = size.x / Math.max(1, size.y);
      if (Math.abs(camera.aspect - aspect) > 1e-3) {
        camera.aspect = aspect;
        camera.fov = 62 + Math.max(0, Math.min(26, (1.2 - aspect) * 34));
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
    },
    key(code, down) {
      if (down) keys.add(code);
      else keys.delete(code);
    },
    drag(dx, dy) {
      lookYaw -= dx * 0.004;
      lookPitch = Math.max(-0.9, Math.min(0.9, lookPitch - dy * 0.003));
    },
    dispose() {
      overlay.remove();
      delete view.dataset.dive;
      fish.dispose();
      weeds.dispose();
      pebbles.dispose();
      sun.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

// two non-indexed geometries with positions and normals, as one.
function mergeTwo(a, b) {
  const parts = [a.index ? a.toNonIndexed() : a, b.index ? b.toNonIndexed() : b];
  const pos = [],
    nor = [];
  for (const g of parts) {
    pos.push(...g.getAttribute("position").array);
    nor.push(...g.getAttribute("normal").array);
  }
  for (const [i, g] of parts.entries()) if (g !== [a, b][i]) g.dispose();
  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  return out;
}
