import { afterAll, beforeAll, expect, test } from "bun:test";
import { navigation } from "../deck/navigation.js";

const dpr = globalThis.devicePixelRatio;
// the corner map repaints at most every 50 ms of wall time. each step below
// advances a fake clock, a second by default, so every step paints.
const now = performance.now;
let clock = 0;
beforeAll(() => {
  globalThis.devicePixelRatio = 1;
  performance.now = () => clock;
});
afterAll(() => {
  if (dpr === undefined) delete globalThis.devicePixelRatio;
  else globalThis.devicePixelRatio = dpr;
  performance.now = now;
});

// read the world width from the rendered atlas, including cached frames.
function fixture() {
  let span,
    paints = 0,
    full = false;
  const width = 4800;
  const brush = new Proxy(
    {
      // the corner map copies only the visible part of the atlas: the whole
      // atlas would span its width scaled by the destination over the source.
      drawImage(atlas, ...rest) {
        const pixels = rest.length === 8 ? (rest[6] * atlas.width) / rest[2] : rest[2];
        span = (width * canvas.clientWidth) / pixels;
        paints++;
      },
      measureText() {
        return { width: 36 };
      },
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  const canvas = {
    clientWidth: 206,
    clientHeight: 127,
    getContext: () => brush,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  };
  const button = {
    getAttribute: () => String(full),
    querySelector: (selector) => (selector === "canvas" ? canvas : {}),
  };
  const document = globalThis.document;
  let draw;
  try {
    globalThis.document = { createElement: () => canvas };
    draw = navigation(button, { bounds: [-3600, -3000, 400, 1800], roads: [], buildings: [] });
  } finally {
    if (document) globalThis.document = document;
    else delete globalThis.document;
  }
  return (kmh, { dt = 1 / 60, expanded = false, walking = false, ticks = 30, gap = 1000 } = {}) => {
    full = expanded;
    clock += gap;
    const active = draw(
      { x: -240, z: -300, carX: -240, carZ: -300, heading: 0, walking, speed: kmh / 3.6, ticks },
      {},
      dt,
    );
    return { span, active, paints };
  };
}

test("the minimap stays close at low speed and caps its highway range", () => {
  const initial = (kmh) => fixture()(kmh).span;
  expect(initial(0)).toBeCloseTo(180);
  expect(initial(8)).toBe(initial(0));
  expect(initial(-24)).toBe(initial(24));
  expect(initial(50)).toBeLessThan(initial(80));
  expect(initial(80)).toBeCloseTo(420);
  expect(initial(150)).toBeCloseTo(660);
  expect(initial(240)).toBe(initial(150));
});

test("the map eases at the same rate across refresh rates and settles after a stop", () => {
  for (const hz of [30, 60, 120]) {
    const step = fixture();
    step(0);
    let view;
    for (let i = 0; i < hz / 2; i++) view = step(160, { dt: 1 / hz });
    expect(view.span).toBeCloseTo(660 - 480 * Math.exp(-3.6 * 0.5));
    expect(view.active).toBe(true);
    const braking = step(0, { dt: 1 / hz });
    expect(braking.span).toBeLessThan(view.span);
    expect(braking.span).toBeGreaterThan(180);
    for (let i = 0; i < hz * 4; i++) view = step(0, { dt: 1 / hz });
    expect(view.span).toBeCloseTo(180);
    expect(view.active).toBe(false);
  }
});

test("the district map, walking and a fresh start don't inherit highway zoom", () => {
  const step = fixture();
  step(160);
  const full = step(160, { expanded: true });
  expect(full.span).toBeGreaterThan(4800);
  expect(step(0, { expanded: true })).toEqual(full);
  expect(step(0).span).toBeCloseTo(180);
  expect(step(10, { walking: true }).span).toBeCloseTo(118);
  expect(step(160).span).toBeCloseTo(660);
  expect(step(0, { ticks: 0 }).span).toBeCloseTo(180);
});

test("the corner map repaints at about 20 hz and keeps easing between paints", () => {
  const paced = fixture();
  paced(0);
  let view;
  // 60 hz frames: a paint every third frame, each easing by the time since the last.
  for (let i = 0; i < 30; i++) view = paced(160, { dt: 1 / 60, gap: 1000 / 60 + 1e-9 });
  expect(view.paints).toBeLessThan(13);
  expect(view.paints).toBeGreaterThan(8);
  expect(view.active).toBe(true);
  const every = fixture();
  every(0);
  for (let i = 0; i < 30; i++) view = every(160, { dt: 1 / 60 });
  // the paced map shows where the eased zoom was at its last paint, within a frame or two.
  expect(Math.abs(paced(160, { dt: 1 / 60, gap: 60 }).span - every(160, { dt: 1 / 60 }).span)).toBeLessThan(1);
  // the open district map is never paced.
  const open = fixture();
  open(0, { expanded: true });
  expect(open(0, { expanded: true, walking: true, gap: 1 }).paints).toBe(2);
});
