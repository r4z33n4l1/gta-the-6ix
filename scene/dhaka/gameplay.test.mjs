// dhaka gameplay rules: fares, ratings and tips, the taka wallet, monsoon
// waterlogging, hartal and vip closures, the police checkpoint and the gps
// detours. the rules are pure, so each test feeds a fixed pose sequence and
// expects the same answer every time. street checks use the collected survey.
import { describe, expect, test } from "bun:test";
import { roadClass } from "./deck/street.js";
import { carStands, rickshawStands } from "./deck/fare-places.js";
import { chooseOffer, clock, createTrip, expectedSeconds, modeFor, modes, quote, roadIndex, settle, unit } from "./deck/fares.js";
import { POCKET_MONEY, RACE_PRIZE, WALLET_KEY, bangla, createWallet, grouped, taka, takaBn } from "./deck/wallet.js";
import {
  CYCLE, activeClosures, checkpoint, closures, createCheckpoint, encode, floodClock, floods, openRoads, plan,
} from "./deck/dhaka-hazards.js";
import { streetGraph } from "../../deck/routes.js";
import { start } from "./courses.js";

const survey = await Bun.file(new URL("./dhaka.json", import.meta.url).pathname).json();
const roads = survey.roads.map(({ name, one, width, points }) => ({ name, one, width, points: points.map(([x, y]) => [x, -y]) }));
const directions = streetGraph(roads);
const route = (a, b) => directions(a, b);
const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const [north, west, south, east] = [-2900, -1950, 1550, 1750];
const within = ([x, z]) => x > north && x < south && z > west && z < east;

// the nearest surveyed road to a point, and its class.
function nearestRoad(p) {
  let best = { d: Infinity };
  for (const road of roads)
    for (let i = 1; i < road.points.length; i++) {
      const [a, b] = [road.points[i - 1], road.points[i]];
      const dx = b[0] - a[0],
        dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
      if (d < best.d) best = { d, road, cls: roadClass(road.width, road.one) };
    }
  return best;
}

// a pose stream: drive in a straight line from a to b at speed, then sit still.
function* drive(a, b, speed, from = 0, extra = {}) {
  const length = hypot(a, b);
  const ticks = Math.ceil((length / speed) * 60);
  for (let t = 1; t <= ticks; t++) {
    const f = t / ticks;
    yield { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, speed, slip: 0, impact: 0, walking: false, ticks: from + t, ...extra };
  }
}
function* wait(at, from, ticks) {
  for (let t = 1; t <= ticks; t++) yield { x: at[0], z: at[1], speed: 0, slip: 0, impact: 0, walking: false, ticks: from + t };
}
// run a whole ride: approach, board, ride at a pace, stop at the drop-off.
function ride(offer, { pace = 8, extra = {}, during } = {}) {
  const trip = createTrip(offer);
  const events = [];
  let t = 0;
  const feed = (poses, road) => {
    for (const p of poses) {
      during?.(p);
      const e = trip.update(p, road?.(p));
      if (e) events.push(e);
      t = p.ticks;
    }
  };
  const near = [offer.pickup.at[0] + 40, offer.pickup.at[1]];
  feed(drive(near, offer.pickup.at, 6, t));
  feed(wait(offer.pickup.at, t, 100));
  feed(drive(offer.pickup.at, offer.drop.at, pace, t, extra), extra.road);
  feed(wait(offer.drop.at, t, 80));
  return { trip, events };
}

describe("fares", () => {
  test("each vehicle hails on its own app with its own rates", () => {
    expect(modeFor("sedan")).toBe(modes.car);
    expect(modeFor("trail")).toBe(modes.car);
    expect(modeFor("cng")).toBe(modes.cng);
    expect(modeFor("rickshaw")).toBe(modes.rickshaw);
    for (const m of Object.values(modes)) {
      // fictional names only.
      expect(["Shohor", "Tring"]).toContain(m.app);
      expect(m.bn).toMatch(/[ঀ-৿]/);
    }
    // a 3 km car ride: base, distance and time, rounded to ten taka.
    expect(quote(modes.car, 3000, 600)).toBe(140);
    expect(quote(modes.car, 500, 60)).toBe(modes.car.minimum);
    expect(quote(modes.cng, 3000, 600)).toBe(100);
    expect(quote(modes.rickshaw, 800, 300)).toBe(60);
    expect(expectedSeconds(modes.car, 2200)).toBe(385);
    expect(clock(125)).toBe("2:05");
  });

  test("every stand is a named place on a road the vehicle may use", () => {
    for (const s of [...carStands, ...rickshawStands]) {
      expect(within(s.at)).toBe(true);
      expect(s.en.length).toBeGreaterThan(3);
      expect(s.bn).toMatch(/[ঀ-৿]/);
      expect(nearestRoad(s.at).d).toBeLessThan(3);
    }
    // rickshaws are hailed on side roads and lanes, never on an avenue.
    for (const s of rickshawStands) expect(nearestRoad(s.at).cls).not.toBe("main");
    expect(new Set([...carStands, ...rickshawStands].map((s) => s.id)).size).toBe(carStands.length + rickshawStands.length);
  });

  test("every stand can reach others at a fair trip length, both ways", () => {
    for (const mode of Object.values(modes)) {
      for (const a of mode.stands) {
        const reachable = mode.stands.filter((b) => {
          if (a === b) return false;
          const there = route(a.at, b.at);
          return there && there.length >= mode.near[0] && there.length <= mode.near[1] && there.points.every(within);
        });
        expect(reachable.length).toBeGreaterThanOrEqual(mode.sideRoads ? 2 : 3);
        expect(route(a.at, start)).toBeTruthy();
        expect(route(start, a.at)).toBeTruthy();
      }
    }
  });

  test("offers are deterministic, start near the driver and vary by trip", () => {
    const at = [-1500, 300];
    const a = chooseOffer({ mode: modes.car, serial: 4, position: at, route });
    const b = chooseOffer({ mode: modes.car, serial: 4, position: at, route });
    expect(a.pickup.id).toBe(b.pickup.id);
    expect(a.drop.id).toBe(b.drop.id);
    expect(a.passenger).toEqual(b.passenger);
    expect(a.metres).toBe(b.metres);
    expect(a.pickup).not.toBe(a.drop);
    const nearest = [...carStands].sort((p, q) => hypot(p.at, at) - hypot(q.at, at)).slice(0, 4);
    expect(nearest).toContain(a.pickup);
    expect(a.metres).toBeGreaterThanOrEqual(modes.car.near[0]);
    expect(a.metres).toBeLessThanOrEqual(modes.car.near[1]);
    const seen = new Set();
    for (let s = 1; s <= 12; s++) seen.add(chooseOffer({ mode: modes.car, serial: s, position: at, route }).drop.id);
    expect(seen.size).toBeGreaterThan(3);
    const short = chooseOffer({ mode: modes.rickshaw, serial: 2, position: [-1200, 1300], route });
    expect(short.metres).toBeLessThanOrEqual(modes.rickshaw.near[1]);
    expect(rickshawStands).toContain(short.pickup);
    expect(unit(3, 1)).toBe(unit(3, 1));
  });

  test("a passenger boards after a stop at the pickup and pays at the drop-off", () => {
    const offer = chooseOffer({ mode: modes.car, serial: 7, position: [-1500, 300], route });
    const { trip, events } = ride(offer, { pace: 9 });
    expect(events).toEqual(["boarded", "complete"]);
    const r = trip.result;
    expect(r.fare).toBe(quote(modes.car, offer.metres, r.seconds));
    expect(r.stars).toBe(5);
    expect(r.rating).toBe(5);
    expect(r.tip).toBeGreaterThan(0);
    expect(r.total).toBe(r.fare + r.tip);
    expect(r.notes[0].en).toBe("Smooth ride");
    // the same stream earns the same result.
    expect(ride(offer, { pace: 9 }).trip.result).toEqual(r);
  });

  test("no boarding while rolling past or standing too far away", () => {
    const offer = chooseOffer({ mode: modes.car, serial: 7, position: [-1500, 300], route });
    const trip = createTrip(offer);
    const p = offer.pickup.at;
    for (const pose of drive([p[0] + 60, p[1]], [p[0] - 60, p[1]], 3)) expect(trip.update(pose)).toBeNull();
    for (const pose of wait([p[0] + 30, p[1]], 2000, 300)) expect(trip.update(pose)).toBeNull();
    expect(trip.phase).toBe("pickup");
  });

  test("late, rough and fast driving cost stars and the tip", () => {
    const offer = chooseOffer({ mode: modes.car, serial: 7, position: [-1500, 300], route });
    // a crawl: well over the expected time.
    const slow = ride(offer, { pace: 2 }).trip.result;
    expect(slow.rating).toBeLessThan(4);
    expect(slow.tip).toBe(0);
    expect(slow.notes.some((n) => n.en.startsWith("Late"))).toBe(true);
    // sliding all the way: a harsh event each second, plus bumps.
    let bump = 0;
    const rough = ride(offer, {
      pace: 9,
      extra: { slip: 0.6 },
      during: (p) => {
        if (p.slip && p.ticks % 240 === 0) bump += 0.2;
        p.impact = p.slip ? bump : 0;
      },
    }).trip;
    expect(rough.harsh).toBeGreaterThan(3);
    expect(rough.impacts).toBeGreaterThan(0);
    expect(rough.result.stars).toBeLessThanOrEqual(3);
    // flat out at 90 km/h in town.
    const fast = ride(offer, { pace: 25 }).trip;
    expect(fast.speedingTicks).toBeGreaterThan(0);
    expect(fast.result.notes.map((n) => n.en)).toContain("Too fast");
  });

  test("a car through floodwater wets shoes; a rickshaw on an avenue is marked down", () => {
    const offer = chooseOffer({ mode: modes.car, serial: 7, position: [-1500, 300], route });
    const wet = ride(offer, { pace: 9, extra: { road: () => ({ depth: 0.6 }) } }).trip.result;
    expect(wet.notes.map((n) => n.en)).toContain("Wet shoes");
    expect(wet.rating).toBeLessThan(5);
    const hop = chooseOffer({ mode: modes.rickshaw, serial: 2, position: [-1200, 1300], route });
    const side = ride(hop, { pace: 5, extra: { road: () => ({ main: false, depth: 0.8 }) } }).trip.result;
    const avenue = ride(hop, { pace: 5, extra: { road: () => ({ main: true }) } }).trip.result;
    // rickshaw riders lift their feet; the side road ride is clean.
    expect(side.notes.map((n) => n.en)).not.toContain("Wet shoes");
    expect(avenue.notes.map((n) => n.en)).toContain("Rode on a main road");
    expect(avenue.rating).toBeLessThan(side.rating);
  });

  test("settle rates a hand-built trip", () => {
    const offer = { metres: 2000, expected: 300 };
    const base = { offer, rideTicks: 200 * 60, harsh: 0, impacts: 0, speedingTicks: 0, mainRoadTicks: 0, wet: false };
    const quick = settle(base, modes.car);
    expect(quick.stars).toBe(5);
    expect(quick.notes.map((n) => n.en)).toEqual(["Smooth ride", "Quick trip"]);
    expect(quick.tip).toBe(Math.round((quick.fare * 0.15) / 10) * 10 + 20);
    const four = settle({ ...base, rideTicks: 300 * 60, harsh: 3 }, modes.car);
    expect(four.rating).toBe(4.1);
    expect(four.stars).toBe(4);
    expect(four.tip).toBe(Math.round((four.fare * 0.05) / 10) * 10);
    const worst = settle({ ...base, rideTicks: 900 * 60, harsh: 9, impacts: 9 }, modes.car);
    expect(worst.rating).toBe(1);
    expect(worst.tip).toBe(0);
  });

  test("the road index tells avenues from side streets", () => {
    const at = roadIndex(roads, (r) => roadClass(r.width, r.one) === "main");
    // gulshan avenue at the spawn, a banani side road, and a park lawn.
    expect(at(start[0], start[1])?.main).toBe(true);
    expect(at(-1301.8, 1504.7)?.main).toBe(false);
    expect(at(-2318.3, 664.9 + 200)).toBeNull();
  });
});

describe("wallet", () => {
  const memory = () => {
    const data = new Map();
    return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), data };
  };

  test("taka are shown in latin and bangla digits with south asian grouping", () => {
    expect(grouped(950)).toBe("950");
    expect(grouped(1250)).toBe("1,250");
    expect(grouped(125000)).toBe("1,25,000");
    expect(grouped(12345678)).toBe("1,23,45,678");
    expect(bangla("1,250")).toBe("১,২৫০");
    expect(taka(1250)).toBe("৳1,250");
    expect(takaBn(1250)).toBe("৳১,২৫০");
  });

  test("fares, tips and race prizes are saved and restored", () => {
    const storage = memory();
    const wallet = createWallet(storage);
    expect(wallet.balance).toBe(POCKET_MONEY);
    wallet.ride({ fare: 180, tip: 30, rating: 5 }, "Banani Road 11");
    wallet.ride({ fare: 120, tip: 0, rating: 3.4 }, "Kakoli");
    expect(wallet.prize(2, "stars")).toBe(2 * RACE_PRIZE);
    expect(wallet.prize(0, "none")).toBe(0);
    expect(wallet.balance).toBe(POCKET_MONEY + 180 + 30 + 120 + 2 * RACE_PRIZE);
    expect(wallet.rating).toBe(4.2);
    const again = createWallet(storage);
    expect(again.state).toEqual(wallet.state);
    expect(JSON.parse(storage.data.get(WALLET_KEY)).trips).toBe(2);
  });

  test("a damaged or tampered save starts a fresh wallet", () => {
    for (const bad of ["{", '{"balance":-5}', '{"balance":10,"fares":0,"tips":0,"prizes":0,"trips":0,"best":0,"ratings":9,"log":[]}', "null"]) {
      const storage = memory();
      storage.setItem(WALLET_KEY, bad);
      expect(createWallet(storage).balance).toBe(POCKET_MONEY);
    }
    // no storage at all still plays.
    const wallet = createWallet({ getItem: () => { throw Error("blocked"); }, setItem: () => { throw Error("blocked"); } });
    wallet.ride({ fare: 100, tip: 0, rating: 4 }, "x");
    expect(wallet.balance).toBe(POCKET_MONEY + 100);
  });
});

describe("monsoon waterlogging", () => {
  test("the water rises with the rain and drains after it stops", () => {
    const clockA = floodClock();
    expect(clockA.advance(60, false)).toBe(0);
    expect(clockA.advance(45 * 60, true)).toBe(1);
    expect(clockA.advance(75 * 60, false)).toBeCloseTo(0.5, 5);
    expect(clockA.advance(75 * 60, false)).toBe(0);
    // ticks only: the same steps reach the same level however they are split.
    const b = floodClock(),
      c = floodClock();
    for (let i = 0; i < 900; i++) b.advance(1, true);
    c.advance(900, true);
    expect(b.level).toBeCloseTo(c.level, 9);
  });

  test("low streets flood on real roads, away from the spawn", () => {
    expect(floods.length).toBeGreaterThanOrEqual(6);
    for (const f of floods) {
      expect(within(f.at)).toBe(true);
      expect(nearestRoad(f.at).d).toBeLessThan(3);
      expect(f.level).toBeGreaterThan(0.4);
      expect(f.level).toBeLessThanOrEqual(1);
      expect(hypot(f.at, start)).toBeGreaterThan(f.radius + 20);
      expect(f.bn).toMatch(/[ঀ-৿]/);
    }
    const dry = plan({ clockTicks: 0, level: 0, player: start });
    expect(dry.zones).toBe("");
    const wet = plan({ clockTicks: 0, level: 1, player: start });
    expect(wet.zones.split(";")).toHaveLength(floods.length);
    // the simulation's grammar: f,x,z,radius,level with level in 0..1.
    for (const part of wet.zones.split(";")) expect(part).toMatch(/^f,-?\d+(\.\d)?,-?\d+(\.\d)?,\d+(\.\d)?,(0(\.\d+)?|1)$/);
    const half = plan({ clockTicks: 0, level: 0.5, player: start });
    expect(half.water.find((f) => f.id === "mohakhali").depth).toBe(0.5);
  });
});

describe("closures and the checkpoint", () => {
  test("vip and hartal closures follow a fixed cycle and cover whole carriageways", () => {
    const minute = 3600;
    const at = (m) => activeClosures(m * minute, null).map((c) => c.id);
    expect(at(0)).toEqual([]);
    expect(at(2)).toEqual(["vip"]);
    expect(at(4)).toEqual([]);
    expect(at(6)).toEqual(["hartal"]);
    expect(at(10 + 6)).toEqual(["hartal"]);
    expect(CYCLE).toBe(10 * minute);
    for (const c of closures) {
      expect(c.bn).toMatch(/[ঀ-৿]/);
      for (const z of c.zones) {
        const near = nearestRoad(z.at);
        expect(near.d).toBeLessThan(near.road.width / 2 + 1);
        // wide enough to close the carriageway it sits on.
        expect(z.radius * 2).toBeGreaterThan(near.road.width);
        for (const s of [...carStands, ...rickshawStands]) expect(hypot(s.at, z.at)).toBeGreaterThan(z.radius + 15);
      }
    }
  });

  test("a closure waits until the player is clear, then holds", () => {
    const zone = closures.find((c) => c.id === "vip").zones[0];
    const held = new Set();
    const t = 2 * 3600;
    expect(activeClosures(t, zone.at, held)).toEqual([]);
    expect(activeClosures(t, [zone.at[0] + 100, zone.at[1]], held).map((c) => c.id)).toEqual(["vip"]);
    // once down, it stays down even if the player drives back up to it.
    expect(activeClosures(t + 60, zone.at, held).map((c) => c.id)).toEqual(["vip"]);
    // races and flights lift every barrier.
    expect(plan({ clockTicks: t, level: 0, player: null, busy: true }).barriers).toEqual([]);
    const live = plan({ clockTicks: t, level: 0, player: null });
    expect(live.zones).toBe(encode([], zone ? [zone] : []));
    expect(live.zones).toMatch(/^b,/);
  });

  test("the gps detours around a hartal closure", () => {
    const hartal = closures.find((c) => c.id === "hartal").zones;
    const open = streetGraph(openRoads(roads, hartal));
    // gulshan 1 to gulshan lake's far side normally crosses the badda link.
    const from = [8.1, -2.9],
      to = [-25.4, -950.7];
    const usual = directions(from, to);
    const around = open(from, to);
    const crosses = (r) => r.points.some((p) => hartal.some((z) => hypot(p, z.at) < z.radius));
    expect(crosses(usual)).toBe(true);
    expect(around).toBeTruthy();
    expect(crosses(around)).toBe(false);
    expect(around.length).toBeGreaterThan(usual.length);
  });

  test("the checkpoint sits on gulshan avenue and is deterministic", () => {
    const near = nearestRoad(checkpoint.at);
    expect(near.road.name).toBe("Gulshan Avenue");
    expect(near.d).toBeLessThan(near.road.width / 2);
    const run = () => {
      const post = createCheckpoint();
      const events = [];
      let ticks = 0,
        last = 0;
      const step = (t) => {
        const d = t - last;
        last = t;
        return d;
      };
      // drive through ten times, minutes apart; stop whenever asked.
      for (let visit = 0; visit < 10; visit++) {
        ticks += 3 * 3600;
        const pass = [[checkpoint.at[0] + 120, checkpoint.at[1]], [checkpoint.at[0] - 120, checkpoint.at[1]]];
        for (const p of drive(pass[0], pass[1], 10, ticks)) {
          ticks = p.ticks;
          let e = post.update(p, ticks, "sedan", step(ticks));
          if (e) events.push(e);
          if (e === "stop") {
            // pull up short of the boom and wait.
            for (const w of wait([checkpoint.at[0] + 15, checkpoint.at[1]], ticks, 240)) {
              ticks = w.ticks;
              e = post.update(w, ticks, "sedan", step(ticks));
              if (e) events.push(e);
            }
            break;
          }
        }
      }
      return events;
    };
    const events = run();
    expect(events).toEqual(run());
    expect(events.filter((e) => e === "waved").length).toBeGreaterThan(events.filter((e) => e === "stop").length);
    expect(events.filter((e) => e === "stop").length).toBeGreaterThan(0);
    expect(events.filter((e) => e === "cleared").length).toBe(events.filter((e) => e === "stop").length);
    // a rickshaw is always waved through.
    const post = createCheckpoint();
    for (let i = 0; i < 6; i++) {
      for (const p of drive([checkpoint.at[0] + 120, checkpoint.at[1]], checkpoint.at, 5, i * 20000)) {
        const e = post.update(p, p.ticks, "rickshaw", 1);
        expect(e === null || e === "waved").toBe(true);
      }
      post.state.cooldown = 0;
    }
  });
});
