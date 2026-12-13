import { afterEach, expect, test } from "bun:test";
import * as T from "../deck/three.js";
import { place } from "../deck/location.js";
import { drivesLeft, trafficFlow } from "../deck/traffic-flow.js";
import { createWeather } from "../deck/weather.js";
import { monsoon } from "../deck/monsoon.js";
import { hornRate, hornVoices, pickVoice, synthStreet } from "../deck/street-synth.js";
import { streetAudio } from "../deck/street-audio.js";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// the profile sits beside a city's location.js only once staged, as in a build.
const stage = await mkdtemp(join(tmpdir(), "dhaka-activity-"));
await copyFile(join(import.meta.dir, "editions/world/activity-profile.js"), join(stage, "activity-profile.js"));
await copyFile(join(import.meta.dir, "../deck/location.js"), join(stage, "location.js"));
const profile = (await import(join(stage, "activity-profile.js"))).activityAt;
await rm(stage, { recursive: true });
const activityAt = (hour, city = "Dhaka") => profile(hour, city);

// these modules read the city at call time, so one run can compare toronto and dhaka.
const original = { key: place.key, city: place.city, activityAt: place.activityAt };
function asDhaka() {
  place.key = "dhaka-drive";
  place.city = "Dhaka";
  place.activityAt = activityAt;
}
afterEach(() => {
  Object.assign(place, original);
  if (original.activityAt === undefined) delete place.activityAt;
  Object.assign(monsoon, { on: false, level: 0, strikes: 0, distance: 0 });
});

const avenue = (one = false) => ({
  name: "Airport Road",
  one,
  width: one ? 10.8 : 14.4,
  points: [
    [0, 500],
    [0, -500],
  ],
});
const focus = { x: 0, z: 0, spectating: true };

test("only dhaka keeps left", () => {
  expect(drivesLeft()).toBe(false);
  asDhaka();
  expect(drivesLeft()).toBe(true);
});

test("dhaka's two-way traffic keeps to the left of its heading", () => {
  const right = trafficFlow([avenue()], [], [], 18).update(focus, 0);
  asDhaka();
  const left = trafficFlow([avenue()], [], [], 18).update(focus, 0);
  expect(new Set(left.map((c) => c.dz)).size).toBe(2);
  // looking along (dx, dz) with x south and z west, positive x * dz is the left side.
  for (const car of right) expect(car.x * car.dz).toBeCloseTo(-5.4, 3);
  for (const car of left) expect(car.x * car.dz).toBeCloseTo(5.4, 3);
});

test("dhaka's one-way traffic uses the left curb lane", () => {
  const east = trafficFlow([avenue(true)], [], [], 1).update(focus, 0)[0];
  asDhaka();
  const west = trafficFlow([avenue(true)], [], [], 1).update(focus, 0)[0];
  expect(east.dz).toBe(-1);
  expect(west.dz).toBe(-1);
  expect(west.x).toBeCloseTo(-east.x, 3);
});

test("full-length buses queue behind a slow leader without clipping through it", () => {
  asDhaka();
  const flow = trafficFlow([avenue(true)], [], [], 24, [], (c) => {
    c.halfLength = 4.25;
    c.halfWidth = 1.25;
    c.free = 8;
  });
  const fleet = flow.update(focus, 0);
  expect(fleet.length).toBeGreaterThan(2);
  const first = fleet.reduce((a, b) => a.z < b.z ? a : b);
  first.free = first.speed = 0;
  for (let i = 0; i < 360; i++) flow.update(focus, 1 / 30);
  const queue = [...fleet].sort((a, b) => a.z - b.z);
  for (let i = 1; i < queue.length; i++) expect(queue[i].z - queue[i - 1].z).toBeGreaterThanOrEqual(8.5);
  expect(queue[1].z - queue[0].z).toBeLessThan(11);
});

test("dhaka stays busy all day and peaks after work", () => {
  asDhaka();
  const traffic = (h) => activityAt(h).traffic;
  for (let h = 0; h < 24; h += 0.25) {
    expect(traffic(h)).toBeGreaterThanOrEqual(0.44);
    expect(traffic(h)).toBeLessThanOrEqual(1.6);
    expect(activityAt(h).walking).toBeLessThanOrEqual(1);
    expect(activityAt(h)).toEqual(activityAt(h + 24));
  }
  expect(traffic(18.5)).toBeGreaterThan(traffic(9.5));
  expect(traffic(9.5)).toBeGreaterThan(traffic(3.5) * 2.5);
  // busier than every other authored city at its own evening peak.
  for (const city of ["New York", "San Francisco", "Beirut", "Dubai"])
    expect(traffic(18.5)).toBeGreaterThan(activityAt(18.5, city).traffic);
});

// a long grid of parallel avenues, enough spawn points for any target.
const grid = Array.from({ length: 9 }, (_, i) => ({
  ...avenue(),
  name: "Avenue " + i,
  points: [
    [(i - 4) * 40, 600],
    [(i - 4) * 40, -600],
  ],
}));
function settle(flow, hour) {
  let fleet = flow.update(focus, 0, null, hour);
  for (let i = 0; i < 40; i++) fleet = flow.update(focus, 0.75, null, hour);
  return fleet;
}

test("dhaka fills more of the same street capacity, rising and falling by the hour", () => {
  place.activityAt = activityAt;
  place.city = "Dhaka";
  // the same early-morning demand, below saturation in both cities.
  const toronto = settle(trafficFlow(grid, [], [], 40), 6.5).length;
  asDhaka();
  const dawn = settle(trafficFlow(grid, [], [], 40), 6.5).length;
  const rush = settle(trafficFlow(grid, [], [], 40), 18.5);
  const night = settle(trafficFlow(grid, [], [], 40), 3.5).length;
  expect(dawn).toBeGreaterThan(toronto);
  expect(rush.length).toBe(40);
  expect(night).toBeLessThan(rush.length * 0.6);
  // denser, slower traffic: closer spacing and lower free speeds.
  for (const car of rush) expect(car.free).toBeLessThan(9);
  let closest = Infinity;
  for (const a of rush)
    for (const b of rush) if (a !== b) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  expect(closest).toBeLessThan(13);
});

test("horn calls quicken with traffic, jams and rain, across an original mix of voices", () => {
  expect(hornRate(1.5, 0)).toBeGreaterThan(hornRate(0.5, 0));
  expect(hornRate(1, 3)).toBeGreaterThan(hornRate(1, 0));
  expect(hornRate(1, 1, 1)).toBeGreaterThan(hornRate(1, 1, 0));
  // a dense jam keeps adding horns beyond the first few waiting vehicles.
  expect(hornRate(1, 12)).toBeGreaterThan(hornRate(1, 4) + 1);
  expect(hornRate(9, 30, 1)).toBeLessThanOrEqual(4.6 * 1.25);
  const seen = new Set();
  for (let r = 0; r < 1; r += 0.01) seen.add(pickVoice(r));
  expect([...seen].sort()).toEqual(Object.keys(hornVoices).sort());
});

// enough of web audio to count the nodes a mix schedules, without a sound card.
function fakeAudio() {
  const made = { oscillators: 0, starts: [] };
  const param = (value = 0) => ({
    value,
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const node = (extra = {}) => ({
    gain: param(1),
    frequency: param(),
    Q: param(),
    pan: param(),
    connect: (next) => next,
    ...extra,
  });
  const context = {
    currentTime: 0,
    sampleRate: 8000,
    createGain: () => node(),
    createBiquadFilter: () => node(),
    createStereoPanner: () => node(),
    createChannelSplitter: () => node(),
    createBuffer: (channels, length) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { getChannelData: (i) => data[i] };
    },
    createBufferSource: () => node({ start() {} }),
    createOscillator: () => {
      made.oscillators++;
      return node({ start: (at) => made.starts.push(at), stop() {} });
    },
  };
  return { context, made };
}

function honks(jam, activity, hour = 12) {
  const { context, made } = fakeAudio();
  let seed = 7;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const street = synthStreet(context, node(), random);
  const before = made.oscillators;
  for (let i = 0; i < 1200; i++) {
    context.currentTime = i * 0.05;
    street.update({ x: 0, z: 0 }, [], [1, 0, 0], hour, false, 1, false, jam, activity, 0);
  }
  return made.oscillators - before;
}
const node = () => ({ connect: (n) => n });

test("a synthesized dhaka street honks more in a jam and at rush hour than at night", () => {
  const quiet = honks(0, 0.45, 3);
  const rush = honks(0, 1.5);
  const jam = honks(4, 1.5);
  expect(quiet).toBeGreaterThan(0);
  expect(rush).toBeGreaterThan(quiet * 1.5);
  expect(jam).toBeGreaterThan(rush);
});

test("dhaka never fetches the toronto street recordings", () => {
  const fetches = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (url) => {
    fetches.push(String(url));
    return Promise.reject(Error("offline"));
  };
  try {
    asDhaka();
    const { context } = fakeAudio();
    const street = streetAudio(context, node(), new AbortController().signal);
    for (let i = 0; i < 200; i++) {
      context.currentTime = i * 0.05;
      street.update({ x: 0, z: 0 }, [], [1, 0, 0], 20, false, 1, false, 2, 1.4, 1);
    }
    street.leave();
    expect(fetches).toEqual([]);
  } finally {
    globalThis.fetch = previous;
  }
});

function withCanvas(run) {
  const previous = globalThis.document;
  const ctx = { setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    run();
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

function storm(city) {
  const scene = new T.Scene();
  const sun = new T.DirectionalLight(0xffe8c7, 4.2);
  const ambient = new T.HemisphereLight(0xcce0ff, 0xb3a798, 0.43);
  scene.fog = new T.FogExp2(0xc5d7e8, 0.00115);
  scene.environmentIntensity = 0.48;
  scene.add(sun, ambient);
  const road = new T.MeshStandardMaterial({ name: "asphalt" });
  scene.add(new T.Mesh(new T.PlaneGeometry(3, 30), road));
  city?.();
  const weather = createWeather(scene, { domElement: { clientWidth: 390 } }, { roads: [] });
  const shader = { uniforms: {}, vertexShader: "#include <project_vertex>", fragmentShader: "#include <normal_fragment_maps>" };
  road.onBeforeCompile(shader);
  const camera = new T.PerspectiveCamera();
  const step = (kind, seconds = 1 / 60) => {
    weather.update(camera, seconds, kind, 15, null, null);
    return { density: scene.fog.density, sun: sun.intensity, downpour: shader.uniforms.downpour.value };
  };
  return { scene, weather, step, swarm: scene.getObjectByName("precipitation") };
}

test("the monsoon toggle deepens dhaka's rain and eases back to a shower", () => {
  withCanvas(() => {
    const { weather, step, swarm } = storm(asDhaka);
    const shower = step("rain");
    expect(shower.downpour).toBe(0);
    monsoon.on = true;
    let state;
    for (let i = 0; i < 40; i++) state = step("rain", 0.25);
    expect(state.downpour).toBe(1);
    expect(monsoon.level).toBe(1);
    expect(state.density).toBeGreaterThan(shower.density * 1.6);
    expect(state.sun).toBeLessThan(shower.sun);
    // lightning strikes while the downpour lasts.
    for (let i = 0; i < 240; i++) step("rain", 0.25);
    expect(monsoon.strikes).toBeGreaterThan(1);
    monsoon.on = false;
    for (let i = 0; i < 40; i++) state = step("rain", 0.25);
    expect(state.downpour).toBe(0);
    expect(state.density).toBeCloseTo(shower.density, 8);
    expect(swarm.count).toBeGreaterThan(9000);
    step("clear");
    weather.dispose();
  });
});

test("the monsoon state leaves other cities' rain untouched", () => {
  withCanvas(() => {
    const { weather, step, swarm } = storm();
    const rain = step("rain");
    monsoon.on = true;
    let state;
    for (let i = 0; i < 40; i++) state = step("rain", 0.25);
    expect(state).toEqual(rain);
    expect(monsoon.strikes).toBe(0);
    expect(swarm.count).toBe(9000);
    weather.dispose();
  });
});
