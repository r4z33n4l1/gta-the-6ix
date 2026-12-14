import { afterAll, expect, test } from "bun:test";
import { stageDeck, testPlace } from "./stage-deck.mjs";
import {
  crowRate,
  idleQueue,
  nearKind,
  nearestWater,
  soundscape,
  waterLevel,
  waterSegments,
} from "./deck/dhaka-audio-mix.js";
import { BULLETINS, score, stations } from "./deck/dhaka-radio-stations.js";
import { lines, scenery, water } from "./deck/water-routes.js";

const stage = stageDeck("audio", testPlace());
afterAll(() => stage.dispose());

// enough of web audio to count what a mix schedules, without a sound card.
function fakeAudio(sampleRate = 8000) {
  const made = { oscillators: 0, sources: 0, starts: [] };
  const param = (value = 0) => ({
    value,
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
    connect() {},
  });
  const node = (extra = {}) => ({
    gain: param(1),
    frequency: param(),
    detune: param(),
    Q: param(),
    pan: param(),
    delayTime: param(),
    playbackRate: param(1),
    connect: (next) => next,
    disconnect() {},
    ...extra,
  });
  const context = {
    currentTime: 0,
    sampleRate,
    createGain: () => node(),
    createBiquadFilter: () => node(),
    createStereoPanner: () => node(),
    createChannelSplitter: () => node(),
    createDelay: () => node(),
    createBuffer: (channels, length, rate) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, duration: length / rate, getChannelData: (i) => data[i] };
    },
    createBufferSource: () => {
      made.sources++;
      return node({ start() {}, stop() {} });
    },
    createOscillator: () => {
      made.oscillators++;
      return node({ start: (at) => made.starts.push(at), stop() {} });
    },
  };
  return { context, made };
}
const sink = () => ({ connect: (n) => n });
function seededRandom(seed = 7) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}

// game metres: x south and z west of gulshan 1 circle.
const SPOTS = [
  { name: "Gulshan 1", kind: "circle", at: [0, 0], radius: 150 },
  { name: "Mohakhali", kind: "market", at: [125.75, 1240.04], radius: 180 },
];

test("crows shout at dawn and dusk, chatter by day and sleep at night", () => {
  expect(crowRate(2)).toBe(0);
  expect(crowRate(23)).toBe(0);
  expect(crowRate(6.2)).toBeGreaterThan(crowRate(13) * 3);
  expect(crowRate(17.8)).toBeGreaterThan(crowRate(13) * 3);
  expect(crowRate(13)).toBeGreaterThan(0);
  expect(crowRate(6.2, 1)).toBeLessThan(crowRate(6.2) * 0.3);
});

test("bazaar voices and pans belong to markets in market hours", () => {
  const at = (x, z, hour = 19) =>
    soundscape({ hour, market: nearKind(x, z, SPOTS, "market"), circle: nearKind(x, z, SPOTS, "circle") });
  const bazaar = at(125, 1240),
    road = at(600, -600);
  expect(bazaar.vendors).toBeGreaterThan(0.2);
  expect(bazaar.market).toBeGreaterThan(0.02);
  expect(road.vendors).toBe(0);
  expect(road.clatter).toBe(0);
  expect(at(125, 1240, 3).vendors).toBeLessThan(bazaar.vendors * 0.2);
  // bus conductors call at the circle by day.
  expect(at(0, 0, 10).conductors).toBeGreaterThan(at(600, -600, 10).conductors);
});

test("water is heard near hatirjheel, and launches wail on the buriganga", () => {
  const segments = waterSegments({ water, lines, scenery });
  // a hatirjheel water taxi stop, and a point on the buriganga launch route.
  const lake = nearestWater(921.6, 108.6, segments);
  const river = nearestWater(...lines.find((l) => l.id === "buriganga-launch").points[3], segments);
  const gulshan1 = nearestWater(0, 0, segments);
  expect(lake.distance).toBeLessThan(30);
  expect(lake.river).toBe(0);
  expect(river.river).toBe(1);
  expect(waterLevel(lake.distance)).toBe(1);
  expect(waterLevel(gulshan1.distance)).toBeLessThan(waterLevel(lake.distance));
  const lakeMix = soundscape({ hour: 12, water: 1, river: 0 });
  const riverMix = soundscape({ hour: 12, water: 1, river: 1 });
  const dry = soundscape({ hour: 12, water: 0 });
  expect(riverMix.launch).toBeGreaterThan(lakeMix.launch * 3);
  expect(lakeMix.toots).toBeGreaterThan(riverMix.toots);
  expect(dry.launch + dry.toots + dry.lap).toBe(0);
});

test("rain drums on tin only while it falls, quieter inside a car", () => {
  expect(soundscape({ hour: 12, wet: 0 }).tin).toBe(0);
  const out = soundscape({ hour: 12, wet: 1 }).tin;
  expect(out).toBeGreaterThan(0.04);
  expect(soundscape({ hour: 12, wet: 1, inside: true }).tin).toBeLessThan(out);
});

test("the idle queue runs a slice at a time and never inside add()", () => {
  const waiting = [];
  const queue = idleQueue((run) => waiting.push(run), 4);
  const ran = [];
  queue.add(() => ran.push(1), () => ran.push(2));
  expect(ran).toEqual([]);
  expect(waiting).toHaveLength(1);
  waiting.shift()({ timeRemaining: () => 0 });
  expect(ran).toEqual([1]);
  waiting.shift()({ timeRemaining: () => 50 });
  expect(ran).toEqual([1, 2]);
  expect(queue.pending).toBe(0);
});

test("the dhaka street builds in idle slices after audio starts, then fills with voices", async () => {
  const { dhakaStreet } = await import(stage.path("dhaka-audio.js"));
  const { context, made } = fakeAudio(48000);
  const waiting = [];
  const queue = idleQueue((run) => waiting.push(run), 4);
  const street = dhakaStreet(context, sink(), new AbortController().signal, { spots: SPOTS, queue, random: seededRandom() });
  const update = (hour, x = 125, z = 1240, wet = 0) =>
    street.update({ x, z }, [], [1, 0, 0], hour, false, 1, false, 3, 1.3, wet);
  // the first update only queues work: no oscillator and no buffer yet.
  update(18);
  expect(made.oscillators).toBe(0);
  expect(made.sources).toBe(0);
  let slices = 0,
    slowest = 0;
  while (waiting.length) {
    const start = performance.now();
    waiting.shift()({ timeRemaining: () => 0 });
    slowest = Math.max(slowest, performance.now() - start);
    slices++;
  }
  expect(slices).toBeGreaterThan(10);
  // generous for a shared ci runner; on a laptop each slice is about a millisecond.
  expect(slowest).toBeLessThan(40);
  expect(street.ready).toBe(true);
  const beds = made.oscillators;
  // a dusk minute in a bazaar: crows, vendors, conductors and pass-bys.
  for (let i = 0; i < 1200; i++) {
    context.currentTime = i * 0.05;
    update(18);
  }
  const dusk = made.oscillators - beds;
  expect(dusk).toBeGreaterThan(100);
  // a dry minute at 3 am far from the market is much quieter.
  const night = made.oscillators;
  for (let i = 1200; i < 2400; i++) {
    context.currentTime = i * 0.05;
    update(3, 600, -600);
  }
  expect(made.oscillators - night).toBeLessThan(dusk * 0.6);
  street.leave();
});

test("dhaka's staged street audio never fetches a recording", async () => {
  const { streetAudio } = await import(stage.path("street-audio.js"));
  const fetches = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (url) => {
    fetches.push(String(url));
    return Promise.reject(Error("offline"));
  };
  try {
    const { context } = fakeAudio();
    const street = streetAudio(context, sink(), new AbortController().signal);
    for (let i = 0; i < 100; i++) {
      context.currentTime = i * 0.05;
      street.update({ x: 0, z: 0 }, [], [1, 0, 0], 20, false, 1, false, 2, 1.4, 1);
    }
    street.leave();
    await Bun.sleep(600);
    expect(fetches).toEqual([]);
  } finally {
    globalThis.fetch = previous;
  }
});

test("each station plays a minute of original music and the talk desk shows bilingual bulletins", async () => {
  expect(stations.map((s) => s.name)).toEqual(["Jamjot", "Ektara", "Gali Beat"]);
  for (const [bn, en] of BULLETINS) {
    expect(bn).toMatch(/[ঀ-৿]/);
    expect(en).toMatch(/^[A-Z][a-z]/);
  }
  const intervals = [];
  const previous = globalThis.setInterval;
  globalThis.setInterval = (fill) => intervals.push(fill);
  try {
    for (const [i] of stations.entries()) {
      const { context, made } = fakeAudio(22050);
      const bars = [];
      const stop = score(context, sink(), i, (bar) => bars.push(bar));
      const fill = intervals.pop();
      for (let t = 0; t < 60; t += 0.1) {
        context.currentTime = t;
        fill();
      }
      stop();
      expect(made.oscillators + made.sources).toBeGreaterThan(300);
      expect(bars.length).toBeGreaterThan(10);
      // notes land ahead of the clock, never behind it.
      expect(Math.min(...made.starts)).toBeGreaterThanOrEqual(0);
    }
  } finally {
    globalThis.setInterval = previous;
  }
});

test("dhaka's radio keeps clear of real station names", async () => {
  const text = await Bun.file(new URL("./deck/radio.js", import.meta.url)).text();
  const all = text + JSON.stringify(stations);
  for (const name of ["Foorti", "Radio Today", "ABC Radio", "Radio Amar", "Dhaka FM", "ঢাকা <b>FM", "Spice FM", "Jago", "Shadhin", "Colours FM", "Bhumi", "Betar", "Capital FM"])
    expect(all).not.toContain(name);
});
