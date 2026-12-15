// what water looks and sounds like in dhaka: a car that goes into a lake
// floats and settles, a swimming player with a camera held at the surface,
// splashes, ripples and boat wakes, synthesized splash sounds, and the
// daytime swimmers. the rules are rust's (logic/src/water.rs, published as
// "water") and water-physics.js's; this file only draws and plays them.
//
// cheap by design: one Points draw call for every droplet and one mesh for
// every ripple, both pooled and hidden while idle, and the swimmers share one
// small instance of the pedestrian rig.
import * as T from "./three.js";
import { createPeople } from "./pedestrians.js";
import { monsoon } from "./monsoon.js";
import {
  DIVE,
  SETTLE,
  FLOAT,
  SWIM_EYE,
  SWIM_FEET,
  carSink,
  parseFloods,
  parseWaterPose,
  waterAt,
} from "./water-physics.js";
import { createSwimmers } from "./swimmers.js";

const DROPS = 288;
const RIPPLES = 40;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const damp = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);
const daylight = (hour) => clamp(Math.min((hour - 5.2) / 1.3, (19 - hour) / 1.3), 0, 1);

// droplets: soft round sprites that fall under gravity and die at the surface.
function dropLayer() {
  const geometry = new T.BufferGeometry();
  const position = new Float32Array(DROPS * 3);
  const alpha = new Float32Array(DROPS);
  const size = new Float32Array(DROPS);
  geometry.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  geometry.setAttribute("alpha", new T.Float32BufferAttribute(alpha, 1));
  geometry.setAttribute("size", new T.Float32BufferAttribute(size, 1));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { scale: { value: 600 }, light: { value: 1 } },
    vertexShader: `attribute float alpha; attribute float size; uniform float scale; varying float vAlpha;
      void main() { vAlpha = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv; gl_PointSize = alpha > 0.0 ? max(1.5, size * scale / -mv.z) : 0.0; }`,
    fragmentShader: `uniform float light; varying float vAlpha;
      void main() { vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c); if (d > 1.0) discard;
        gl_FragColor = vec4(vec3(0.86, 0.92, 0.94) * light, vAlpha * (1.0 - d * d)); }`,
  });
  const points = new T.Points(geometry, material);
  points.name = "water-drops";
  points.frustumCulled = false;
  points.visible = false;
  return { points, position, alpha, size, geometry, material };
}

// ripples and foam: flat quads on the water, a ring (or a foam disc) each.
function rippleLayer() {
  const geometry = new T.BufferGeometry();
  const position = new Float32Array(RIPPLES * 4 * 3);
  const uv = new Float32Array(RIPPLES * 4 * 2);
  const alpha = new Float32Array(RIPPLES * 4);
  const foam = new Float32Array(RIPPLES * 4);
  const index = [];
  for (let i = 0; i < RIPPLES; i++) {
    uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    const o = i * 4;
    index.push(o, o + 2, o + 1, o, o + 3, o + 2);
  }
  geometry.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("alpha", new T.Float32BufferAttribute(alpha, 1));
  geometry.setAttribute("foam", new T.Float32BufferAttribute(foam, 1));
  geometry.setIndex(index);
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { light: { value: 1 } },
    vertexShader: `attribute float alpha; attribute float foam; varying vec2 vUv; varying float vAlpha; varying float vFoam;
      void main() { vUv = uv; vAlpha = alpha; vFoam = foam; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float light; varying vec2 vUv; varying float vAlpha; varying float vFoam;
      void main() { float r = length(vUv * 2.0 - 1.0); if (r > 1.0) discard;
        float ring = smoothstep(0.72, 0.9, r) * (1.0 - smoothstep(0.92, 1.0, r));
        float disc = (1.0 - smoothstep(0.2, 1.0, r)) * (0.55 + 0.45 * sin(r * 31.0 + vUv.x * 17.0));
        float a = mix(ring, disc, vFoam) * vAlpha;
        gl_FragColor = vec4(vec3(0.9, 0.95, 0.96) * light, a); }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "water-ripples";
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 2;
  return { mesh, position, alpha, foam, geometry, material };
}

// original synthesized splashes: a filtered noise burst for the slap, a
// falling sine for the "bloop", and a scatter of droplet ticks after it.
function splashVoice(sound) {
  let noise = null;
  function buffer(context) {
    if (noise?.sampleRate === context.sampleRate) return noise;
    const length = Math.floor(context.sampleRate * 1.6);
    noise = context.createBuffer(1, length, context.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = seed / 0x3fffffff - 1;
    }
    return noise;
  }
  function tone(context, output, from, to, at, length, gain, type = "sine") {
    const osc = context.createOscillator();
    const g = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(g).connect(output);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  // size: 0.1 a stroke, 0.5 a person, 1 a car. distance in metres.
  function splash(size, distance = 0) {
    const voice = sound?.voice?.();
    if (!voice) return;
    const { context, output, level } = voice;
    const gain = (level * 0.55 * Math.min(1, 0.25 + size)) / (1 + distance / 10);
    if (gain < 0.004) return;
    const now = context.currentTime;
    const length = 0.18 + 0.9 * size;
    const src = context.createBufferSource();
    src.buffer = buffer(context);
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(5200 - 3000 * size, now);
    filter.frequency.exponentialRampToValueAtTime(260 + 200 * (1 - size), now + length);
    const g = context.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.01);
    g.gain.exponentialRampToValueAtTime(gain * 0.3, now + length * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, now + length);
    src.connect(filter).connect(g).connect(output);
    src.start(now, Math.random() * 0.4);
    src.stop(now + length + 0.05);
    tone(context, output, 520 - 300 * size, 90 + 40 * (1 - size), now + 0.01, 0.12 + 0.25 * size, gain * 0.5);
    const ticks = Math.round(2 + 6 * size);
    for (let i = 0; i < ticks; i++) {
      const at = now + 0.08 + Math.random() * (0.25 + 0.6 * size);
      tone(context, output, 1400 + Math.random() * 1800, 700 + Math.random() * 400, at, 0.035, gain * 0.12);
    }
  }
  // air escaping a sinking car.
  function glug(distance = 0) {
    const voice = sound?.voice?.();
    if (!voice) return;
    const { context, output, level } = voice;
    const gain = (level * 0.3) / (1 + distance / 8);
    if (gain < 0.004) return;
    const now = context.currentTime;
    for (let i = 0; i < 3; i++) tone(context, output, 180 + 60 * Math.random(), 70, now + i * 0.09, 0.11, gain * (1 - i * 0.25));
  }
  return { splash, glug };
}

export function mountWater({ view, scene, signal }) {
  const drops = dropLayer();
  const ripples = rippleLayer();
  scene.add(drops.points, ripples.mesh);
  const particles = Array.from({ length: DROPS }, () => ({ life: 0 }));
  const rings = Array.from({ length: RIPPLES }, () => ({ life: 0 }));
  let nextDrop = 0,
    nextRing = 0,
    live = 0;
  const swimmers = createSwimmers();
  let people = null,
    crowd = [];
  const player = { x: 0, y: 0, z: 0, yaw: 0, scale: 1, style: 424242, swim: { stroke: 0, motion: 0, dive: 0 } };
  const style = document.createElement("style");
  style.textContent = `.water-under{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .25s;
    background:radial-gradient(ellipse at 50% 30%,rgba(60,120,110,.35),rgba(10,45,45,.78));mix-blend-mode:multiply}
    [data-underwater="true"] .water-under{opacity:1}`;
  const under = document.createElement("div");
  under.className = "water-under";
  view.append(style, under);
  let voice = null;
  let floods = [];
  let state = null,
    splashes = null,
    lastSwimming = false,
    carY = null,
    roadY = null,
    lastPose = null,
    clock = 0,
    nextStroke = 0,
    nextGlug = 0,
    wakeClock = 0;
  const camState = { at: null };

  function drop(x, y, z, vx, vy, vz, size = 0.06, life = 1.2, surface = y - 0.1) {
    const p = particles[nextDrop];
    nextDrop = (nextDrop + 1) % DROPS;
    Object.assign(p, { x, y, z, vx, vy, vz, size, life, age: 0, surface });
  }
  function ring(x, y, z, size, life = 1.6, foam = 0) {
    const r = rings[nextRing];
    nextRing = (nextRing + 1) % RIPPLES;
    Object.assign(r, { x, y: y + 0.03 + foam * 0.01, z, size, life, age: 0, foam });
  }
  // a splash of droplets and rings where something hits the water.
  function splash(x, surface, z, size, rand = Math.random) {
    const n = Math.round(8 + 110 * size);
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const out = (0.6 + 2.6 * rand()) * (0.4 + size);
      const r = rand() * (0.3 + 1.6 * size);
      drop(
        x + Math.cos(a) * r,
        surface + 0.05,
        z + Math.sin(a) * r,
        Math.cos(a) * out,
        2 + rand() * (2.5 + 4 * size),
        Math.sin(a) * out,
        0.05 + 0.09 * rand() * (0.5 + size),
        1.6,
        surface,
      );
    }
    ring(x, surface, z, 1 + 3.5 * size, 1.4 + size);
    ring(x, surface, z, 0.6 + 2 * size, 1.1 + size);
    if (size > 0.3) ring(x, surface, z, 1.2 + 2.6 * size, 2.2 + 1.5 * size, 1);
    live = 2;
  }

  function step(dt, camera) {
    let busy = false;
    const pos = drops.position,
      alpha = drops.alpha,
      size = drops.size;
    for (let i = 0; i < DROPS; i++) {
      const p = particles[i];
      if (p.life <= 0) {
        alpha[i] = 0;
        continue;
      }
      p.age += dt;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.age >= p.life || (p.vy < 0 && p.y < p.surface)) {
        p.life = 0;
        alpha[i] = 0;
        continue;
      }
      busy = true;
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      alpha[i] = 0.95 * (1 - (p.age / p.life) ** 2);
      size[i] = p.size;
    }
    drops.points.visible = busy;
    if (busy) {
      drops.geometry.attributes.position.needsUpdate = true;
      drops.geometry.attributes.alpha.needsUpdate = true;
      drops.geometry.attributes.size.needsUpdate = true;
      const fov = (camera.fov * Math.PI) / 180;
      drops.material.uniforms.scale.value = (view.clientHeight * Math.min(2, devicePixelRatio || 1)) / (2 * Math.tan(fov / 2));
    }
    let rippling = false;
    const rp = ripples.position,
      ra = ripples.alpha,
      rf = ripples.foam;
    for (let i = 0; i < RIPPLES; i++) {
      const r = rings[i];
      const o = i * 4;
      if (r.life <= 0 || (r.age += dt) >= r.life) {
        r.life = 0;
        ra.fill(0, o, o + 4);
        continue;
      }
      rippling = true;
      const t = r.age / r.life;
      const s = r.size * (r.foam ? 0.7 + 0.5 * t : 0.15 + 0.85 * Math.sqrt(t));
      const corners = [-s, -s, s, -s, s, s, -s, s];
      for (let k = 0; k < 4; k++) {
        rp[(o + k) * 3] = r.x + corners[k * 2];
        rp[(o + k) * 3 + 1] = r.y;
        rp[(o + k) * 3 + 2] = r.z + corners[k * 2 + 1];
      }
      ra.fill((r.foam ? 0.75 : 0.6) * (1 - t) * (1 - t), o, o + 4);
      rf.fill(r.foam, o, o + 4);
    }
    ripples.mesh.visible = rippling;
    if (rippling) {
      ripples.geometry.attributes.position.needsUpdate = true;
      ripples.geometry.attributes.alpha.needsUpdate = true;
      ripples.geometry.attributes.foam.needsUpdate = true;
    }
    return busy || rippling;
  }

  // city.js calls this before the camera rig reads the pose. returns true
  // while something is still moving (a splash, a sinking car, swimmers).
  function frame(pose, dt, { camera, transit, sound, hour = 15, sky = "clear" } = {}) {
    if (!pose) return false;
    voice ??= splashVoice(sound);
    lastPose = pose;
    clock += dt;
    const next = parseWaterPose(pose.water);
    const light = 0.3 + 0.7 * daylight(hour);
    drops.material.uniforms.light.value = ripples.material.uniforms.light.value = light;
    let busy = false;

    // the car: floating, then settled with its roof awash; on the bed in the shallows.
    if (next && next.sunk > 0) {
      const bob = 0.05 * Math.sin(clock * 1.4) * (1 - clamp((next.sunk - FLOAT) / (SETTLE - FLOAT), 0, 1));
      const target = next.carSurface - carSink(next.sunk) + bob;
      carY = carY === null ? next.carSurface - 0.15 : damp(carY, target, 5, dt);
      pose.carY = carY;
      pose.wetCar = true;
      busy ||= next.sunk < SETTLE;
      if (next.sunk > FLOAT && next.sunk < SETTLE && clock > nextGlug) {
        nextGlug = clock + 0.6 + Math.random() * 0.7;
        const r = Math.random() * 1.4;
        const a = Math.random() * 6.28;
        for (let i = 0; i < 3; i++)
          drop(pose.carX + Math.cos(a) * r, next.carSurface + 0.02, pose.carZ + Math.sin(a) * r, 0, 0.9 + Math.random(), 0, 0.05, 0.5, next.carSurface);
        ring(pose.carX + Math.cos(a) * r, next.carSurface, pose.carZ + Math.sin(a) * r, 0.7, 1.2);
        voice.glug(Math.hypot(camera.position.x - pose.carX, camera.position.z - pose.carZ));
      }
    } else if (next && !pose.walking && next.kind && next.kind !== "flood" && next.depth > 0.05 && !waterAt(pose.carX, pose.carZ).deck) {
      const target = next.surface - next.depth;
      carY = carY === null ? target : damp(carY, target, 6, dt);
      pose.carY = carY;
      pose.wetCar = true;
    } else {
      // hand the heights back to the road once out of the water: only the
      // values this file set, never a raised road's.
      carY = null;
      if (pose.wetCar) delete pose.carY, delete pose.wetCar;
    }

    // the player: wading on the bed, or swimming with the eye at the surface.
    const swimming = Boolean(next?.swimming);
    // a walker on a bridge or a jetty stands on its deck, not on the bed.
    const wading = next && next.kind && next.kind !== "flood" && next.depth > 0.05 && !waterAt(pose.x, pose.z).deck;
    if (pose.walking && next && (swimming || wading)) {
      const target = swimming ? next.surface - SWIM_FEET - next.dive * DIVE : next.surface - next.depth;
      roadY = roadY === null ? target : damp(roadY, target, swimming ? 7 : 9, dt);
      pose.roadY = roadY;
      pose.wetRoad = true;
    } else {
      roadY = null;
      if (pose.wetRoad) delete pose.roadY, delete pose.wetRoad;
    }
    if (swimming) pose.swim = Math.round(next.dive * 100) / 100;
    else delete pose.swim;
    const underwater = swimming && next.dive * DIVE > SWIM_EYE + 0.05;
    if (view.dataset.underwater !== String(underwater)) view.dataset.underwater = String(underwater);

    // splashes: rust counts every entry; the deck shows each one once.
    if (next && splashes !== null && next.splashes > splashes) {
      const dx = camera.position.x - pose.x,
        dz = camera.position.z - pose.z;
      if (next.sunk > 0 && next.sunk < 1.5) {
        splash(pose.carX, next.carSurface, pose.carZ, 1);
        voice.splash(1, Math.hypot(camera.position.x - pose.carX, camera.position.z - pose.carZ));
      } else {
        splash(pose.x, next.surface, pose.z, 0.5);
        voice.splash(0.5, Math.hypot(dx, dz));
      }
    }
    if (next) splashes = next.splashes;
    if (!next && !pose.walking) splashes = 0;
    if (lastSwimming && !swimming && next) {
      // climbing out: water running off.
      for (let i = 0; i < 12; i++) drop(pose.x + (Math.random() - 0.5) * 0.6, next.surface + 1.2, pose.z + (Math.random() - 0.5) * 0.6, 0, -0.5, 0, 0.04, 0.8, next.surface);
      ring(pose.x, next.surface, pose.z, 1.2, 1.4);
      voice.splash(0.18, 0);
    }
    lastSwimming = swimming;

    // the player's own swimmer, seen from the surface-held camera.
    crowd = [];
    if (swimming) {
      const speed = Math.abs(pose.speed || 0);
      player.x = pose.x;
      player.z = pose.z;
      player.y = next.surface;
      player.yaw = Math.PI - pose.heading;
      player.swim.motion = damp(player.swim.motion, speed > 0.25 ? 1 : 0, 2.5, dt);
      player.swim.stroke += dt * (1.3 + 1.7 * player.swim.motion);
      player.swim.dive = next.dive;
      if (view.dataset.camera !== "free") crowd.push(player);
      if (speed > 0.3 && clock > nextStroke && next.dive < 0.2) {
        nextStroke = clock + 0.62;
        const fx = Math.sin(pose.heading),
          fz = -Math.cos(pose.heading);
        ring(pose.x + fx * 0.8, next.surface, pose.z + fz * 0.8, 0.9, 1.3);
        for (let i = 0; i < 4; i++) drop(pose.x + fx * 0.9, next.surface + 0.05, pose.z + fz * 0.9, (Math.random() - 0.5) * 0.8, 1.2 + Math.random(), (Math.random() - 0.5) * 0.8, 0.04, 0.6, next.surface);
        voice.splash(0.06, 2);
      }
      busy = true;
    }

    // daytime swimmers, who keep clear of the boats and of the player.
    const boats = [];
    for (const b of transit?.boats ?? []) {
      const near = Math.abs(b.x - pose.x) < 600 && Math.abs(b.z - pose.z) < 600;
      if (!near) continue;
      boats.push(b);
    }
    const raining = monsoon.on || sky === "rain" || sky === "storm";
    const npcs = swimmers.step(dt, { eye: pose, hour, raining, boats, player: { x: pose.x, z: pose.z } });
    for (const s of npcs) {
      crowd.push(s);
      const d = Math.hypot(s.x - camera.position.x, s.z - camera.position.z);
      if (d < 90 && s.swim.motion > 0.5 && (s.nextRing ??= clock) <= clock) {
        s.nextRing = clock + 0.9 + Math.random() * 0.5;
        ring(s.x + Math.sin(s.heading) * 0.7, s.y, s.z - Math.cos(s.heading) * 0.7, 0.75, 1.2);
      }
    }
    if (npcs.length) busy = true;
    if (view.dataset.swimmers !== String(npcs.length)) view.dataset.swimmers = String(npcs.length);

    // a wake behind each moving boat near the camera.
    wakeClock -= dt;
    if (wakeClock <= 0) {
      wakeClock = 0.45;
      for (const b of boats) {
        if (b.wake < 0.25 || Math.hypot(b.x - camera.position.x, b.z - camera.position.z) > 160) continue;
        ring(b.x - b.dx * b.length * 0.5, b.y, b.z - b.dz * b.length * 0.5, 1.6 + 1.4 * b.wake, 2.4);
      }
    }

    if (crowd.length || people) {
      people ??= createPeople(scene, { domElement: view }, () => crowd, 24);
      people.update(pose, dt);
    }
    state = next;
    busy = step(dt, camera) || busy;
    return busy;
  }

  // a camera held at the surface behind a swimmer, dipping under with a dive.
  // a drag hands it back to the free look (city.js's own rig).
  function camera(cam, dt) {
    if (!state?.swimming || !lastPose || view.dataset.camera === "free") {
      camState.at = null;
      return false;
    }
    const { x, z, heading } = lastPose;
    const fx = Math.sin(heading),
      fz = -Math.cos(heading);
    const dive = state.dive;
    const want = [x - fx * 2.7, state.surface + 0.95 - dive * 2.1, z - fz * 2.7];
    if (!camState.at) camState.at = want;
    else camState.at = camState.at.map((v, i) => damp(v, want[i], 6, dt));
    cam.position.set(...camState.at);
    cam.lookAt(x + fx * 2.2, state.surface - 0.1 - dive * 1.8, z + fz * 2.2);
    const underwater = cam.position.y < state.surface - 0.04;
    if (view.dataset.underwater !== String(underwater)) view.dataset.underwater = String(underwater);
    return true;
  }

  // where the npc swimmers are, for scene/dhaka/water-check.mjs.
  view.waterSwimmers = () => crowd.filter((p) => p !== player).map(({ x, y, z, state }) => ({ x, y, z, state }));
  signal?.addEventListener("abort", dispose, { once: true });
  function dispose() {
    scene.remove(drops.points, ripples.mesh);
    drops.geometry.dispose();
    drops.material.dispose();
    ripples.geometry.dispose();
    ripples.material.dispose();
    people?.dispose();
    style.remove();
    under.remove();
    delete view.waterSwimmers;
  }
  return {
    frame,
    camera,
    // the hazards string sent to rust, so floods read the same water.
    floods(raw) {
      floods = parseFloods(raw);
    },
    // the deck's own query, flood water included.
    waterAt: (x, z) => waterAt(x, z, floods),
    // for a check: make a splash of a given size at a point.
    splash: (x, z, size = 0.5) => {
      const w = waterAt(x, z, floods);
      splash(x, w.wet ? w.surface : 0, z, size);
    },
    get swimmers() {
      return crowd.filter((p) => p !== player).length;
    },
    dispose,
  };
}
