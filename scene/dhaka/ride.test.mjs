// riding as a passenger: drivers, refusals, prices and haggling, the autopilot
// on real streets, and paying from the wallet. all pure and deterministic.
import { describe, expect, test } from "bun:test";
import { roadClass } from "./deck/street.js";
import { carStands, rickshawStands } from "./deck/fare-places.js";
import { createHaggle, driverFor, lines, personalities, price, proRata, refusal } from "./deck/haggle.js";
import { createAutopilot, pilots } from "./deck/autopilot.js";
import { POCKET_MONEY, createWallet } from "./deck/wallet.js";
import { closures, openRoads } from "./deck/dhaka-hazards.js";
import { streetGraph } from "../../deck/routes.js";

const survey = await Bun.file(new URL("./dhaka.json", import.meta.url).pathname).json();
const roads = survey.roads.map(({ name, one, width, points }) => ({ name, one, width, points: points.map(([x, y]) => [x, -y]) }));
const isMain = (r) => roadClass(r.width, r.one) === "main";
const everywhere = streetGraph(roads);
const sideStreets = streetGraph(roads.filter((r) => !isMain(r)));
const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe("drivers and refusals", () => {
  test("each driver id always has the same name and temper", () => {
    const a = driverFor(17, "cng"),
      b = driverFor(17, "cng");
    expect(a).toEqual(b);
    expect(Object.keys(personalities)).toContain(a.personality);
    const tempers = new Set(Array.from({ length: 40 }, (_, i) => driverFor(i, "rickshaw").personality));
    expect(tempers.size).toBe(3);
    for (const line of [lines.hail, lines.where, lines.far, lines.avenue, lines.night, lines.flood, lines.leave])
      expect(line.bn).toMatch(/[ঀ-৿]/);
  });

  test("a rickshaw won't go far, onto an avenue or late at night; a cng won't wade", () => {
    expect(refusal({ kind: "rickshaw", metres: 1200 })).toBeNull();
    expect(refusal({ kind: "rickshaw", metres: 4000 })).toBe(lines.far);
    expect(refusal({ kind: "rickshaw", metres: 900, avenue: true })).toBe(lines.avenue);
    expect(refusal({ kind: "rickshaw", metres: 900, hour: 23.5 })).toBe(lines.night);
    expect(refusal({ kind: "rickshaw", metres: 900, hour: 3 })).toBe(lines.night);
    // rickshaws pedal through floodwater.
    expect(refusal({ kind: "rickshaw", metres: 900, depth: 0.9 })).toBeNull();
    expect(refusal({ kind: "cng", metres: 4000, avenue: true, hour: 23.5 })).toBeNull();
    expect(refusal({ kind: "cng", metres: 3000, depth: 0.8 })).toBe(lines.flood);
    expect(refusal({ kind: "cng", metres: 12000 })).toBe(lines.far);
    expect(refusal({ kind: "cng", metres: 1000, routed: false })).toBe(lines.noRoute);
  });
});

describe("haggling", () => {
  const driver = (personality, kind = "cng") => ({ ...driverFor(5, kind), personality });

  test("the opening ask follows distance, weather, hour and temper", () => {
    const base = price({ driver: driver("friendly"), metres: 2000 });
    expect(base.ask).toBeGreaterThan(base.fair);
    expect(base.floor).toBeLessThan(base.ask);
    expect(price({ driver: driver("friendly"), metres: 4000 }).ask).toBeGreaterThan(base.ask);
    expect(price({ driver: driver("friendly"), metres: 2000, rain: true }).ask).toBeGreaterThan(base.ask);
    expect(price({ driver: driver("friendly"), metres: 2000, hour: 22 }).ask).toBeGreaterThan(base.ask);
    expect(price({ driver: driver("sly"), metres: 2000 }).ask).toBeGreaterThan(price({ driver: driver("stubborn"), metres: 2000 }).ask);
    expect(price({ driver: driver("friendly", "rickshaw"), metres: 800 }).ask).toBeLessThan(base.ask);
    for (const p of [base, price({ driver: driver("sly"), metres: 3100, rain: true, seed: 9 })]) {
      expect(p.ask % 10).toBe(0);
      expect(p.floor % 10).toBe(0);
    }
    expect(price({ driver: driver("sly"), metres: 2000, seed: 3 })).toEqual(price({ driver: driver("sly"), metres: 2000, seed: 3 }));
  });

  test("accepting takes the ask at once", () => {
    const talk = createHaggle({ driver: driver("sly"), ask: 200, floor: 120 });
    talk.accept();
    expect(talk.state).toBe("deal");
    expect(talk.price).toBe(200);
    expect(talk.line.en).toContain("200");
  });

  test("offering less brings the price down in two to four rounds", () => {
    for (const personality of Object.keys(personalities)) {
      const talk = createHaggle({ driver: driver(personality), ask: 300, floor: 200 });
      let rounds = 0;
      while (talk.state === "open" && rounds < 10) {
        talk.split();
        rounds++;
      }
      expect(talk.state).toBe("deal");
      expect(talk.price).toBeLessThan(300);
      expect(talk.price).toBeGreaterThanOrEqual(200);
      expect(rounds).toBeGreaterThanOrEqual(1);
      expect(talk.round).toBeLessThanOrEqual(personalities[personality].rounds + 1);
    }
    // a friendly driver gives more ground than a stubborn one.
    const friendly = createHaggle({ driver: driver("friendly"), ask: 300, floor: 200 });
    const stubborn = createHaggle({ driver: driver("stubborn"), ask: 300, floor: 200 });
    friendly.offer(220);
    stubborn.offer(220);
    expect(friendly.ask).toBeLessThan(stubborn.ask);
  });

  test("a lowball sends the driver away, and so does holding out too long", () => {
    const insulted = createHaggle({ driver: driver("stubborn"), ask: 300, floor: 200 });
    insulted.offer(60);
    expect(insulted.state).toBe("gone");
    expect(insulted.line).toBe(lines.leave);
    const stubborn = createHaggle({ driver: driver("stubborn"), ask: 300, floor: 200 });
    for (let i = 0; i < 8 && stubborn.state === "open"; i++) stubborn.offer(150);
    expect(stubborn.state).toBe("gone");
    // walking away ends it politely.
    const walk = createHaggle({ driver: driver("friendly"), ask: 300, floor: 200 });
    expect(walk.walk()).toBe(lines.walk);
    expect(walk.state).toBe("gone");
    expect(walk.offer(500)).toBe(lines.walk);
  });

  test("the same driver, seed and offers always strike the same deal", () => {
    const run = (seed) => {
      const talk = createHaggle({ driver: driver("sly"), ask: 260, floor: 160, seed });
      const said = [talk.line.en];
      for (const step of ["less", "split", "less", "split", "split"]) {
        if (talk.state !== "open") break;
        talk[step]();
        said.push(talk.line.en);
      }
      return { said, price: talk.price, state: talk.state };
    };
    expect(run(4)).toEqual(run(4));
    expect(run(4).state).toBe("deal");
  });

  test("a typed offer is rounded to ten taka", () => {
    const talk = createHaggle({ driver: driver("friendly"), ask: 200, floor: 150 });
    talk.offer(187);
    expect(talk.offered).toBe(190);
    expect(proRata(200, 0.5)).toBe(100);
    expect(proRata(200, 1.4)).toBe(200);
    expect(proRata(155, 0.33)).toBe(50);
  });
});

describe("the autopilot", () => {
  const drive = (pilot, seconds, env = () => ({})) => {
    const poses = [];
    for (let i = 0; i < seconds * 20 && !pilot.state.done; i++) poses.push(pilot.step(0.05, env(pilot.pose())));
    return poses;
  };

  test("a cng drives a real route to the end, left of the centre line", () => {
    const from = carStands.find((s) => s.id === "gulshan1").at,
      to = carStands.find((s) => s.id === "azad").at;
    const route = everywhere(from, to);
    const pilot = createAutopilot(route.points, "cng");
    const poses = drive(pilot, 600);
    expect(pilot.state.done).toBe(true);
    const end = poses.at(-1);
    expect(hypot([end.x, end.z], route.points.at(-1))).toBeLessThan(pilots.cng.lane + 0.5);
    expect(Math.max(...poses.map((p) => p.speed))).toBeLessThanOrEqual(pilots.cng.top + 1e-9);
    // mid-route, the vehicle sits to the left of its direction of travel.
    const mid = poses[Math.floor(poses.length / 2)];
    const centre = pilot.frame(mid.along);
    const left = (mid.x - centre.x) * centre.dz - (mid.z - centre.z) * centre.dx;
    expect(left).toBeGreaterThan(1);
    // the same steps give the same poses.
    expect(drive(createAutopilot(route.points, "cng"), 600)).toEqual(poses);
  });

  test("it slows for a sharp corner", () => {
    const pilot = createAutopilot([[0, 0], [-200, 0], [-200, 200]], "cng");
    const poses = drive(pilot, 120);
    const atCorner = poses.find((p) => p.along >= 199);
    const straight = Math.max(...poses.filter((p) => p.along < 150).map((p) => p.speed));
    expect(atCorner.speed).toBeLessThan(straight * 0.6);
  });

  test("it waits out a red light but squeezes past a stuck vehicle", () => {
    const line = [[0, 0], [-400, 0]];
    const red = createAutopilot(line, "cng");
    drive(red, 30, (p) => ({ stop: 60 - p.along, light: true }));
    expect(red.state.s).toBeLessThan(60);
    expect(red.state.s).toBeGreaterThan(50);
    const jam = createAutopilot(line, "cng");
    drive(jam, 30, (p) => ({ stop: 60 - p.along, light: false }));
    expect(jam.state.s).toBeGreaterThan(60);
  });

  test("a pedal rickshaw is slower than a cng", () => {
    const line = [[0, 0], [-300, 0]];
    const cng = createAutopilot(line, "cng"),
      rickshaw = createAutopilot(line, "rickshaw");
    drive(cng, 20);
    drive(rickshaw, 20);
    expect(rickshaw.state.s).toBeLessThan(cng.state.s * 0.6);
    expect(Math.max(rickshaw.state.speed, ...[0])).toBeLessThanOrEqual(pilots.rickshaw.top);
  });
});

describe("routes and payment", () => {
  test("rickshaw rides between stands keep to the side streets", () => {
    const at = (id) => rickshawStands.find((s) => s.id === id).at;
    const route = sideStreets(at("r-banani6"), at("r-banani10b"));
    expect(route).toBeTruthy();
    expect(route.length).toBeLessThan(2600);
    const mains = roads.filter(isMain);
    const onMain = (p) =>
      mains.some((r) =>
        r.points.some((q, i) => {
          if (!i) return false;
          const a = r.points[i - 1];
          const dx = q[0] - a[0],
            dz = q[1] - a[1];
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
          return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]) < 0.5;
        }),
      );
    const inner = route.points.slice(2, -2);
    expect(inner.filter(onMain).length).toBeLessThan(inner.length * 0.1);
  });

  test("a cng detours around a hartal closure", () => {
    const hartal = closures.find((c) => c.id === "hartal").zones;
    const open = streetGraph(openRoads(roads, hartal));
    const route = open([8.1, -2.9], [-25.4, -950.7]);
    expect(route.points.some((p) => hartal.some((z) => hypot(p, z.at) < z.radius))).toBe(false);
  });

  test("the fare comes out of the wallet, never below zero", () => {
    const data = new Map();
    const wallet = createWallet({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
    expect(wallet.balance).toBe(POCKET_MONEY);
    expect(wallet.canPay(120)).toBe(true);
    expect(wallet.pay(120, "Ride to Kakoli")).toBe(true);
    expect(wallet.balance).toBe(POCKET_MONEY - 120);
    expect(wallet.pay(10_000, "too much")).toBe(false);
    expect(wallet.pay(-5, "negative")).toBe(false);
    expect(wallet.balance).toBe(POCKET_MONEY - 120);
    expect(createWallet({ getItem: (k) => data.get(k) ?? null, setItem() {} }).state.spent).toBe(120);
  });
});
