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

test("waterAt has the shared water api's shape", () => {
  const g = ghat("plaza");
  const at = W.waterAt(...g.berth);
  expect(Object.keys(at).sort()).toEqual(["depth", "flow", "kind", "surface", "wet"]);
  expect(at).toMatchObject({ wet: true, surface: P.WATER, kind: "lake", flow: [0, 0] });
  expect(at.depth).toBeGreaterThan(0.25);
  expect(W.waterAt(...g.landing.slice(0, 2)).wet).toBe(false);
  const river = W.waterAt(...ghat("sadarghat").berth);
  expect(river.kind).toBe("river");
  expect(Math.hypot(...river.flow)).toBeCloseTo(0.45, 5);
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
