// the noka: its waters, rowing physics, staying afloat, the raised decks, the
// majhi's courses, the rental bargain and the wallet, and the rust twin's
// golden runs. UPDATE_NOKA_GOLDEN=1 rewrites the goldens in noka.rs.
import { afterAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bake, stageDeck } from "./water/noka.mjs";

const { stage, done } = await stageDeck();
afterAll(done);
const P = await import(join(stage, "noka-physics.js"));
const W = await import(join(stage, "noka-water.js"));
const R = await import(join(stage, "water-routes.js"));
const Rent = await import(join(stage, "noka-rental.js"));
const Wallet = await import(join(stage, "wallet.js"));
const waters = W.nokaWaters();
const ghat = (id) => W.ghats.find((g) => g.id === id);
const afloat = (s, v) => !P.hullBlocked(waters, s.x, s.z, s.hx, s.hz, P.WATER + P.VARIANTS[v].height + P.HEADROOM);
const calm = { flow: [0, 0], wind: [0, 0], depth: 2 };

test("the baked waters are current with their sources", async () => {
  const { js, rs } = await bake(stage);
  expect(js).toBe(readFileSync(join(import.meta.dir, "deck/noka-waters.js"), "utf8"));
  expect(rs).toBe(readFileSync(join(import.meta.dir, "noka_water.rs"), "utf8"));
});

test("the noka reads depth and current from the shared water query", () => {
  const g = ghat("plaza");
  const at = W.waterAt(...g.berth);
  for (const key of ["wet", "surface", "depth", "flow", "kind"]) expect(at).toHaveProperty(key);
  expect(at).toMatchObject({ wet: true, kind: "lake", flow: [0, 0] });
  expect(at.depth).toBeGreaterThan(0.3);
  expect(W.waterAt(...g.landing.slice(0, 2)).wet).toBe(false);
  // every ghat's berth is water to the shared query as well as to the noka.
  for (const h of W.ghats) expect(W.waterAt(...h.berth).wet).toBe(true);
  const river = W.waterAt(...ghat("sadarghat").berth);
  expect(river.kind).toBe("river");
  expect(Math.hypot(...river.flow)).toBeGreaterThan(0.05);
  // the noka's own river line agrees on which way is downstream.
  const own = waters.flow(...ghat("sadarghat").berth);
  expect(own[0] * river.flow[0] + own[1] * river.flow[1]).toBeGreaterThan(0);
});

test("every ghat lies on its lake or river beside a dry landing", () => {
  expect(W.ghats.map((g) => g.id)).toEqual(["plaza", "fdc", "rampura", "gulshan", "banani", "sadarghat"]);
  for (const g of W.ghats) {
    const s = P.nokaState(...g.berth, ...g.heading);
    for (const v of Object.keys(P.VARIANTS)) expect(afloat(s, v)).toBe(true);
    expect(waters.areaAt(g.landing[0], g.landing[1])).toBe(-1);
    expect(Math.hypot(g.landing[0] - g.berth[0], g.landing[1] - g.berth[1])).toBeLessThan(70);
    expect(g.bn).toMatch(/ঘাট/);
  }
  expect(ghat("banani").area).toBe("Banani Lake");
});

test("rowing builds speed with momentum, and one oar turns the boat", () => {
  const g = ghat("plaza");
  const s = P.nokaState(...g.berth, ...g.heading);
  let top = 0;
  for (let i = 0; i < 60 * 12; i++) top = Math.max(top, P.nokaSpeed(P.stepNoka(s, "oars", { forward: 1, turn: 0 }, calm, waters)));
  expect(top).toBeGreaterThan(1.6);
  expect(top).toBeLessThan(2.6);
  const [x, z] = [s.x, s.z];
  for (let i = 0; i < 60 * 5; i++) P.stepNoka(s, "oars", { forward: 0, turn: 0 }, calm, waters);
  expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThan(3);
  const spin = P.nokaState(...ghat("rampura").berth, ...ghat("rampura").heading);
  for (let i = 0; i < 60 * 4; i++) P.stepNoka(spin, "oars", { forward: 0, turn: 1 }, calm, waters);
  const [hx, hz] = ghat("rampura").heading;
  expect(spin.hx * -hz + spin.hz * hx).toBeGreaterThan(0.3);
});

test("a noka driven at the banks never leaves the water", () => {
  for (const g of W.ghats)
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const s = P.nokaState(...g.berth, Math.cos(a), Math.sin(a));
      if (!afloat(s, "motor")) continue;
      let bumps = 0;
      for (let i = 0; i < 60 * 30; i++) {
        P.stepNoka(s, "motor", { forward: 1, turn: i % 600 < 300 ? 0.3 : -0.3 }, { flow: waters.flow(s.x, s.z), wind: [2, 1], depth: waters.depth(s.x, s.z) }, waters);
        if (s.hit) bumps++;
        if (!afloat(s, "motor")) throw Error(`${g.id} left the water at ${s.x}, ${s.z}`);
      }
      void bumps;
    }
});

test("the majhi rows under the raised decks from police plaza to gulshan lake", () => {
  const from = ghat("plaza"),
    to = ghat("gulshan");
  const course = P.planCourse(waters, from.berth, to.berth, "chhoi");
  expect(course).not.toBeNull();
  const same = P.planCourse(waters, from.berth, to.berth, "chhoi");
  expect(same.points).toEqual(course.points);
  const s = P.nokaState(...from.berth, ...from.heading);
  const under = new Set();
  let arrived = false;
  for (let i = 0; i < 60 * 60 * 15 && !arrived; i++) {
    const m = P.majhi(s, course);
    arrived = m.arrived;
    P.stepNoka(s, "chhoi", m.input, { flow: [0, 0], wind: [0.8, -0.5], depth: waters.depth(s.x, s.z) }, waters);
    expect(afloat(s, "chhoi")).toBe(true);
    const b = waters.under(s.x, s.z);
    if (b) under.add(b.id);
  }
  expect(arrived).toBe(true);
  expect(Math.hypot(s.x - to.berth[0], s.z - to.berth[1])).toBeLessThan(8);
  expect([...under].sort()).toEqual(["hatirjheel-link-road", "hatirjheel-plaza-road"]);
  // a course never joins two waters that do not meet.
  expect(P.planCourse(waters, from.berth, ghat("banani").berth)).toBeNull();
});

test("the low decks stop a noka and the piers stand under the raised ones", () => {
  const west = waters.bridges.find((b) => b.id === "hatirjheel-west");
  const [a, b] = [west.line[0], west.line.at(-1)];
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (waters.areaAt(...mid) >= 0) expect(waters.obstacle(...mid, P.WATER + 1)).toBe("bridge");
  expect(waters.piers.length).toBeGreaterThanOrEqual(8);
  for (const p of waters.piers) {
    expect(waters.obstacle(p.x, p.z, -10)).toBe("pier");
    expect(waters.under(p.x, p.z)).not.toBeNull();
    // clear of the water taxi's fairway.
    for (const line of R.lines)
      for (let i = 1; i < line.points.length; i++)
        expect(P.segmentDistance(...line.points[i - 1], ...line.points[i], p.x, p.z)).toBeGreaterThan(15);
  }
});

// the same scripted runs as scenario() in noka.rs.
function scenario(name) {
  const [id, variant, steps] = { row: ["plaza", "oars", 1200], spin: ["rampura", "oars", 600], bank: ["fdc", "motor", 1800], pole: ["banani", "pole", 1200], drift: ["sadarghat", "chhoi", 1800] }[name];
  const g = ghat(id);
  // the drift starts out in the stream, on the launches' fairway.
  const at = name === "drift" ? W.nokaWorld().flow.line[6] : g.berth;
  const s = P.nokaState(at[0], at[1], g.heading[0], g.heading[1]);
  for (let i = 0; i < steps; i++) {
    const input = { row: { forward: 1, turn: -0.15 }, spin: { forward: 0, turn: i < 300 ? 1 : 0 }, bank: { forward: 1, turn: 0.4 }, pole: { forward: 1, turn: 0.2 } }[name] ?? { forward: 0, turn: 0 };
    P.stepNoka(s, variant, input, { flow: waters.flow(s.x, s.z), wind: [0.8, -0.5], depth: waters.depth(s.x, s.z) }, waters);
  }
  return [s.x, s.z, s.hx, s.hz, s.vx, s.vz, s.r];
}

test("noka.rs pins the same golden runs bit for bit", () => {
  const names = ["row", "spin", "bank", "pole", "drift"];
  const runs = names.map((n) => [n, scenario(n)]);
  for (const [n, v] of runs) expect(scenario(n)).toEqual(v);
  const f = (n) => (/[.e]/.test(String(n)) ? String(n) : n + ".0");
  const block = "// GOLDEN BEGIN\npub const GOLDEN: &[(&str, [f64; 7])] = &[\n" + runs.map(([n, v]) => `    ("${n}", [${v.map(f).join(", ")}]),`).join("\n") + "\n];\n// GOLDEN END";
  const path = join(import.meta.dir, "noka.rs");
  const rs = readFileSync(path, "utf8");
  const current = rs.match(/\/\/ GOLDEN BEGIN[\s\S]*?\/\/ GOLDEN END/)[0];
  if (process.env.UPDATE_NOKA_GOLDEN) writeFileSync(path, rs.replace(current, block));
  else expect(current).toBe(block);
  // the row and pole runs get under way; the drift run goes downstream.
  const moved = (n, from) => Math.hypot(runs[n][1][0] - from[0], runs[n][1][1] - from[1]);
  expect(moved(0, ghat("plaza").berth)).toBeGreaterThan(30);
  expect(moved(3, ghat("banani").berth)).toBeGreaterThan(30);
  const start = W.nokaWorld().flow.line[6];
  const flow = waters.flow(...start);
  expect((runs[4][1][0] - start[0]) * flow[0] + (runs[4][1][1] - start[1]) * flow[1]).toBeGreaterThan(4);
});

test("renting a noka: a bilingual bargain, then the wallet pays once", () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const wallet = Wallet.createWallet(storage);
  const start = wallet.balance;
  const g = ghat("plaza");
  const majhi = Rent.majhiFor(g, 0);
  expect(majhi.name).toBeTruthy();
  expect(majhi.nameBn).toMatch(/[ঀ-৿]/);
  const quote = Rent.rentQuote({ ghat: g, variant: "oars", mode: "self", seed: 0 });
  expect(quote.ask).toBeGreaterThanOrEqual(quote.floor);
  const talk = Rent.createRental({ ghat: g, variant: "oars", mode: "self", seed: 0 });
  expect(talk.line.en).toMatch(/taka/);
  expect(talk.line.bn).toMatch(/টাকা/);
  talk.split();
  if (talk.state === "open") talk.accept();
  expect(talk.state).toBe("deal");
  const price = talk.price;
  expect(price).toBeLessThanOrEqual(quote.ask);
  expect(Rent.payRental(wallet, talk, g)).toBe(true);
  expect(wallet.balance).toBe(start - price);
  // paying twice for the same bargain is refused.
  expect(Rent.payRental(wallet, talk, g)).toBe(false);
  expect(wallet.balance).toBe(start - price);
  // a ride with the majhi is priced by the course, the engine costs more.
  const near = Rent.rentQuote({ ghat: g, variant: "oars", mode: "ride", metres: 400, seed: 0 });
  const far = Rent.rentQuote({ ghat: g, variant: "oars", mode: "ride", metres: 2400, seed: 0 });
  expect(far.ask).toBeGreaterThan(near.ask);
  expect(Rent.rentQuote({ ghat: g, variant: "motor", mode: "self", seed: 0 }).ask).toBeGreaterThan(quote.ask);
  // a broke rider cannot hire.
  const poor = Wallet.createWallet({ getItem: () => JSON.stringify({ balance: 5, fares: 0, tips: 0, prizes: 0, spent: 0, trips: 0, ratings: 0, best: 0, log: [] }), setItem() {} });
  const t2 = Rent.createRental({ ghat: g, variant: "oars", mode: "self", seed: 1 });
  t2.accept();
  expect(Rent.payRental(poor, t2, g)).toBe(false);
  expect(poor.balance).toBe(5);
  // the same ghat, seed and offers give the same bargain.
  const a = Rent.createRental({ ghat: g, variant: "chhoi", mode: "self", seed: 3 });
  const b = Rent.createRental({ ghat: g, variant: "chhoi", mode: "self", seed: 3 });
  a.offer(100);
  b.offer(100);
  expect([a.state, a.ask, a.line]).toEqual([b.state, b.ask, b.line]);
});

test("the noka models are textureless primitives no taller than the clearance they are checked at", async () => {
  const M = await import(join(stage, "noka-model.js"));
  const kit = M.createNokaKit();
  for (const variant of Object.keys(P.VARIANTS))
    for (const crew of [{}, { rower: "majhi", passenger: true }, { rower: "player" }]) {
      const { geometry, top } = kit.model(variant, M.ACCENTS[0], crew);
      expect(geometry.getAttribute("uv")).toBeUndefined();
      geometry.computeBoundingBox();
      const b = geometry.boundingBox;
      expect(b.max.z - b.min.z).toBeLessThan(P.LENGTH + 3.4);
      expect(b.max.x - b.min.x).toBeLessThan(P.BEAM + 0.8);
      // the boat itself, crew seated, fits under the height the bridges check.
      if (variant !== "pole" || !crew.rower) expect(top).toBeLessThanOrEqual(P.VARIANTS[variant].height + 0.02);
      const boat = kit.create(variant, M.ACCENTS[1], crew);
      boat.update({ x: 900, z: 100, hx: 0, hz: 1, speed: 1.5, phase: 0.3, working: true, clock: 2 });
      expect(boat.group.position.x).toBe(900);
      boat.dispose();
    }
  const walks = kit.landings(W.ghats);
  expect(walks.geometry.getAttribute("position").count).toBeGreaterThan(100);
  for (const m of Object.values(kit.materials)) expect(m.map ?? null).toBeNull();
  kit.dispose();
});

test("the lakebed is built only when diving, from primitives, and surfaces cleanly", async () => {
  // the dive is a dynamic import, never a static one: it costs nothing until used.
  const source = readFileSync(join(import.meta.dir, "deck/noka.js"), "utf8");
  expect(source).not.toMatch(/^import .*underwater/m);
  expect(source).toMatch(/import\("\.\/underwater\.js"\)/);
  // a document just big enough for the overlay.
  const node = () => ({ dataset: {}, textContent: "", innerHTML: "", append() {}, remove() {}, addEventListener() {}, querySelector: () => node() });
  const before = globalThis.document;
  globalThis.document = { createElement: () => node() };
  const U = await import(join(stage, "underwater.js"));
  const M = await import(join(stage, "noka-model.js"));
  const kit = M.createNokaKit();
  const view = node();
  let surfaced = 0;
  const dive = U.createUnderwater({ view, seed: 42, depth: 2.6, heading: 0.4, piers: [{ x: 12, z: -6, r: 0.9 }], place: "Hatirjheel Lake", hour: 15, wreck: kit.model("oars", "#4d5a48", {}).geometry, onSurface: () => surfaced++ });
  const names = dive.sights.map((s) => s.name);
  for (const want of ["an old rickshaw wheel", "bottles", "a tyre", "drain pipes", "a sunken noka", "a bridge pier's footing"]) expect(names).toContain(want);
  let rendered = 0;
  const renderer = { getSize: (v) => v.set(1280, 720), render: () => rendered++ };
  for (let i = 0; i < 400; i++) dive.render(renderer, 1 / 30);
  expect(rendered).toBe(400);
  expect(view.dataset.dive).toBe("touring");
  // the bell stays in the water: under the surface, over the bed.
  expect(dive.camera.position.y).toBeLessThan(-0.4);
  expect(dive.camera.position.y).toBeGreaterThan(-7.5);
  dive.key("KeyW", true);
  for (let i = 0; i < 60; i++) dive.render(renderer, 1 / 30);
  expect(view.dataset.dive).toBe("exploring");
  dive.key("KeyW", false);
  const textures = [];
  dive.scene.traverse((o) => o.material && textures.push(o.material.map ?? null));
  expect(textures.every((t) => t === null)).toBe(true);
  dive.dispose();
  expect(view.dataset.dive).toBeUndefined();
  kit.dispose();
  globalThis.document = before;
});

test("E stays the car's get-out: only a player on foot, dry and outdoors hires a noka", async () => {
  const K = await import(join(stage, "noka-keys.js"));
  const g = ghat("gulshan");
  const at = { x: 21.29, z: -355.7, speed: 0 };
  // the water check's car, settled in gulshan lake 8 m from the ghat (rust's
  // water pose: swim, dive, surface, depth, kind, sunk, carSurface, splashes).
  const sunk = { ...at, walking: false, water: "0,0,-0.12,1.45,0,9,-0.12,1" };
  const parked = { ...at, walking: false, water: "" };
  const walker = { ...at, walking: true, water: "" };
  const swimmer = { ...at, walking: true, water: "1,0,-0.12,2.2,0,0,0,1" };
  const indoors = { ...walker, room: "lobby" };
  for (const pose of [sunk, parked, swimmer, indoors]) {
    expect(K.canHire(pose)).toBe(false);
    expect(K.hireTakesE({ phase: "idle", pose, near: g })).toBe(false);
  }
  expect(K.hireTakesE({ phase: "idle", pose: walker, near: g })).toBe(true);
  // not while typing, flying, talking, afloat or away from a ghat.
  expect(K.hireTakesE({ phase: "idle", pose: walker, near: g, typing: true })).toBe(false);
  expect(K.hireTakesE({ phase: "idle", pose: walker, near: g, flight: true })).toBe(false);
  for (const phase of ["talk", "row", "ride", "dive"]) expect(K.hireTakesE({ phase, pose: walker, near: g })).toBe(false);
  expect(K.hireTakesE({ phase: "idle", pose: walker, near: null })).toBe(false);
  // b and the transit button: a dry car may hire (it is parked at the kerb);
  // a car in the lake or a swimmer may not.
  expect(K.ghatOffered(parked)).toBe(true);
  expect(K.ghatOffered(walker)).toBe(true);
  expect(K.ghatOffered(sunk)).toBe(false);
  expect(K.ghatOffered(swimmer)).toBe(false);
  // noka.js asks the rule before claiming E, and its hire button needs a walker.
  const source = readFileSync(join(import.meta.dir, "deck/noka.js"), "utf8");
  expect(source).toMatch(/e\.code === "KeyE" && !e\.repeat && hireTakesE\(/);
  expect(source).toMatch(/canHire\(pose\) && distance < GHAT_REACH/);
});
