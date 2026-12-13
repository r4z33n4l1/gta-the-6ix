// dense dhaka streets: traffic density by road class and hour, footprints that
// never overlap, crowds that keep to the footpaths, vehicles that yield to
// people crossing, and the draw budget at each density setting. the shared deck
// is staged with dhaka's own deck and location over it, as the city build does.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck } from "./stage-deck.mjs";

const stage = stageDeck("streets", "");
for (const file of ["location.js", "courses.js", "signs.js"]) copyFileSync(join(import.meta.dir, file), stage.path(file));
afterAll(stage.dispose);

const T = await import(stage.path("three.js"));
const { place } = await import(stage.path("location.js"));
const { activityAt } = await import(stage.path("activity-profile.js"));
const { trafficFlow } = await import(stage.path("traffic-flow.js"));
const { createTraffic } = await import(stage.path("traffic.js"));
const D = await import(stage.path("density.js"));
const F = await import(stage.path("fleet.js"));
const C = await import(stage.path("crowd.js"));
const P = await import(stage.path("people.js"));
const L = await import(stage.path("street-life.js"));
const { street, roadClass } = await import(stage.path("street.js"));
const { monsoon } = await import(stage.path("monsoon.js"));
// world.js wires the hourly profile into the place for the regional cities.
place.activityAt = activityAt;

// the surveyed roads around gulshan 1 circle in game metres (survey z is east).
const survey = JSON.parse(readFileSync(join(import.meta.dir, "dhaka.json"), "utf8"));
const toGame = (points) => points.map(([x, z]) => [x, -z]);
const near = (road, x, z, r) => road.points.some(([a, b]) => (a - x) ** 2 + (b + z) ** 2 < r * r);
const roadsNear = (x, z, r) => survey.roads.filter((road) => near(road, x, z, r)).map((road) => ({ ...road, points: toGame(road.points) }));
const gulshan = roadsNear(0, 0, 520);
const focus = { x: -56, z: 20, spectating: true };

beforeEach(() => {
  D.density.set("normal");
  Object.assign(monsoon, { on: false, level: 0 });
  street.rain = false;
});

function run(flow, seconds, hour, people = [], dt = 0.25) {
  let fleet = flow.update(focus, 0, null, hour, people);
  for (let t = 0; t < seconds; t += dt) fleet = flow.update(focus, dt, null, hour, people);
  return fleet;
}
// a dhaka flow on the gulshan roads, with the fleet's kinds and observe hook.
function dhakaFlow(roads = gulshan) {
  const fleet = F.createFleet({ batch: () => ({}), add() {}, capacity: place.streetCapacity, cars: 1 });
  const flow = trafficFlow(roads, [], [], place.streetCapacity, [], fleet.assign);
  return {
    update(pose, dt, flight, hour, people = []) {
      const streets = flow.update(pose, dt, flight, hour, people);
      fleet.observe(streets, dt, pose);
      return streets;
    },
  };
}

describe("traffic density", () => {
  test("the setting and the hour set the street target, phones default low", () => {
    expect(D.defaultLevel(true)).toBe("low");
    expect(D.defaultLevel(false)).toBe("normal");
    const peak = activityAt(18.5).traffic,
      night = activityAt(3.5).traffic,
      morning = activityAt(9).traffic;
    const target = (level, demand) => D.trafficTarget(place.streetCapacity, demand, level);
    expect(target("low", peak)).toBeLessThan(target("normal", peak));
    expect(target("normal", peak)).toBeLessThan(target("dhaka", peak));
    // several times the old street of 48 vehicles at the evening peak.
    expect(target("normal", peak)).toBeGreaterThanOrEqual(2.5 * 48);
    expect(target("dhaka", peak)).toBe(D.MAX.vehicles);
    // a morning rush, an evening peak and a quieter small hours.
    expect(target("normal", morning)).toBeGreaterThan(target("normal", night) * 2.5);
    expect(target("normal", peak)).toBeGreaterThanOrEqual(target("normal", morning));
    expect(target("normal", night)).toBeGreaterThan(0.2 * target("normal", peak));
  });

  test("gulshan fills to the target at the evening rush and thins overnight", () => {
    const counts = {};
    for (const hour of [3.5, 18.5]) counts[hour] = run(dhakaFlow(), 50, hour).length;
    expect(counts[18.5]).toBeGreaterThan(90);
    expect(counts[18.5]).toBeGreaterThan(counts[3.5] * 2.2);
    D.density.set("dhaka");
    expect(run(dhakaFlow(), 50, 18.5).length).toBeGreaterThan(counts[18.5] * 1.2);
  });

  test("rickshaws own the side roads and main roads carry buses, cngs and motorbikes", () => {
    const tally = { main: {}, side: {} };
    for (let id = 0; id < 4000; id++)
      for (const road of ["main", "side"]) {
        const kind = F.pick(id, true, road, 15);
        tally[road][kind] = (tally[road][kind] ?? 0) + 1 / 4000;
      }
    expect(tally.side.rickshaw).toBeGreaterThan(0.5);
    expect(tally.main.rickshaw).toBeLessThan(0.08);
    expect(tally.main.bus + tally.main.cng + tally.main.motorbike).toBeGreaterThan(0.55);
    expect(tally.main.car).toBeGreaterThan(0.2);
    expect(tally.main.truck).toBeGreaterThan(0.01);
    // goods trucks come in at night.
    const trucks = (hour) => F.mix("main", hour).truck;
    expect(trucks(2)).toBeGreaterThan(trucks(15) * 4);
    expect(trucks(2)).toBeGreaterThan(0.08);
    // on the real roads: most rickshaws are spawned off the avenues.
    const fleet = run(dhakaFlow(), 40, 17.5);
    const kinds = (cls) => fleet.filter((c) => c.road === cls).map((c) => c.kind);
    const side = kinds("side");
    expect(side.length).toBeGreaterThan(10);
    expect(side.filter((k) => k === "rickshaw").length / side.length).toBeGreaterThan(0.35);
    const main = kinds("main");
    expect(main.filter((k) => k === "rickshaw").length / Math.max(1, main.length)).toBeLessThan(0.15);
    expect(new Set(fleet.map((c) => c.kind)).size).toBeGreaterThanOrEqual(5);
  });

  test("rickshaws hug the left kerb and motorbikes ride the lane lines", () => {
    for (const width of [5.8, 10.05, 13.4]) {
      const one = width > 6;
      for (let id = 0; id < 50; id++) {
        const r = F.lateral("rickshaw", id, width, one);
        expect(r).toBeGreaterThan(0);
        const lane = one ? width / Math.round(width / 3.6) : width / 2;
        // the rickshaw's kerb edge stays inside its lane.
        expect(r + F.kinds.rickshaw.width / 2).toBeLessThan(lane / 2);
        const bike = F.lateral("motorbike", id, width, one);
        expect(bike).toBeLessThan(0.01);
      }
    }
    // on a three-lane avenue most motorbikes are on a line between lanes.
    const lanes = 3,
      width = 10.05,
      lane = width / lanes;
    let onLine = 0;
    for (let id = 0; id < 200; id++) {
      const x = -F.lateral("motorbike", id, width, true) / lane;
      if (Math.abs(x - Math.round(x - 0.5) - 0.5) < 0.1) onLine++;
    }
    expect(onLine / 200).toBeGreaterThan(0.55);
  });

  test("main roads crawl in stop and go waves at the rush and monsoon slows everyone", () => {
    const fleet = run(dhakaFlow(), 60, 18.5);
    const main = fleet.filter((c) => c.road === "main");
    expect(main.length).toBeGreaterThan(20);
    const mean = (list) => list.reduce((a, c) => a + c.speed, 0) / list.length;
    const crawling = main.filter((c) => c.speed < 1.5).length / main.length;
    expect(crawling).toBeGreaterThan(0.3);
    expect(mean(main)).toBeLessThan(5);
    const quiet = run(dhakaFlow(), 60, 3.5).filter((c) => c.road === "main" && c.kind !== "rickshaw");
    expect(mean(quiet)).toBeGreaterThan(mean(main) * 1.3);
    // a monsoon downpour cuts the pace every vehicle asks for.
    const c = { id: 3, kind: "cng", road: "side", cruise: 10, free: 10, s: 0 };
    const fleetObserve = F.createFleet({ batch: () => ({}), add() {} });
    fleetObserve.observe([c], 0);
    const dry = c.free;
    Object.assign(monsoon, { on: true, level: 1 });
    fleetObserve.observe([c], 0);
    expect(c.free).toBeLessThan(dry * 0.65);
  });
});

// oriented footprints, shrunk by a few centimetres for float noise.
function overlap(a, b, slack = 0.05) {
  const la = a.halfLength - slack,
    wa = a.halfWidth - slack,
    lb = b.halfLength - slack,
    wb = b.halfWidth - slack;
  const x = a.x - b.x,
    z = a.z - b.z;
  const cos = Math.abs(a.dx * b.dx + a.dz * b.dz),
    sin = Math.abs(a.dx * b.dz - b.dx * a.dz);
  return (
    Math.abs(x * a.dx + z * a.dz) < la + lb * cos + wb * sin &&
    Math.abs(x * a.dz - z * a.dx) < wa + lb * sin + wb * cos &&
    Math.abs(x * b.dx + z * b.dz) < lb + la * cos + wa * sin &&
    Math.abs(x * b.dz - z * b.dx) < wb + la * sin + wa * cos
  );
}

describe("no clipping", () => {
  test("no two vehicle footprints overlap through two minutes of the rush, and no knot lasts", () => {
    D.density.set("dhaka");
    const flow = dhakaFlow();
    let fleet = flow.update(focus, 0, null, 18);
    let worst = 0,
      checked = 0;
    for (let i = 0; i < 120 * 15; i++) {
      fleet = flow.update(focus, 1 / 15, null, 18);
      if (i % 15) continue;
      let hits = 0;
      for (let a = 0; a < fleet.length; a++)
        for (let b = a + 1; b < fleet.length; b++) {
          checked++;
          if (overlap(fleet[a], fleet[b])) hits++;
        }
      worst = Math.max(worst, hits);
    }
    expect(checked).toBeGreaterThan(100000);
    expect(worst).toBe(0);
    // jams crawl and clear: no knot holds a vehicle for good, and a good share
    // of the rush is still on the move.
    expect(fleet.filter((c) => c.still > 45).length).toBe(0);
    expect(fleet.filter((c) => c.speed > 1).length).toBeGreaterThan(fleet.length * 0.25);
  });
});

describe("crowds", () => {
  const stops = C.busStops(gulshan);
  const stalls = L.stallSites(gulshan, { stops });
  const sim = () => C.crowdSim({ roads: gulshan, stops, stalls });
  const onRoad = C.carriageways(gulshan);

  test("footpaths keep off every carriageway and break at the junctions", () => {
    const walks = C.sidewalks(gulshan);
    expect(walks.length).toBeGreaterThan(gulshan.length);
    for (const walk of walks)
      for (let i = 1; i < walk.length; i++) {
        const [ax, az] = walk[i - 1],
          [bx, bz] = walk[i];
        for (let t = 0; t <= 1; t += 0.25) expect(onRoad(ax + (bx - ax) * t, az + (bz - az) * t)).toBeNull();
      }
  });

  test("people stay on footpaths unless they are crossing", () => {
    const crowd = sim();
    let total = 0,
      crossed = 0;
    for (let i = 0; i < 400; i++) {
      const { people, crossers } = crowd.update(focus, 0.25, { clock: i * 0.25, hour: 17, budget: D.LEVELS.dhaka });
      for (const p of people) expect(onRoad(p.x, p.z)).toBeNull();
      total = Math.max(total, people.length);
      for (const p of crossers) {
        if (onRoad(p.x, p.z)) {
          crossed++;
          // anyone on a carriageway is walking across it and flagged as crossing.
          expect(p.path?.crossing).toBe(true);
          expect(p.y).toBeLessThan(0.05);
        }
      }
    }
    expect(total).toBeGreaterThan(D.LEVELS.dhaka.people * 0.6);
    expect(crossed).toBeGreaterThan(20);
  });

  test("crowds gather at the circles, bus stops and stalls, and thin at night and in the rain", () => {
    const crowd = sim();
    const count = (at, opts) => crowd.update(at, 0, { clock: 100, hour: 17, budget: D.LEVELS.normal, ...opts }).people.length;
    const circle = count({ x: 0, z: 0 });
    // a quieter residential block well away from every hotspot.
    const quiet = C.crowdSim({ roads: roadsNear(-2400, -300, 400) }).update({ x: -2400, z: 300 }, 0, {
      clock: 100,
      hour: 17,
      budget: D.LEVELS.normal,
    }).people;
    expect(circle).toBeGreaterThan(quiet.length);
    expect(count({ x: 0, z: 0 }, { walking: activityAt(3).walking })).toBeLessThan(circle * 0.5);
    expect(count({ x: 0, z: 0 }, { wet: 1 })).toBeLessThan(circle * 0.6);
    expect(stops.length).toBeGreaterThan(2);
    expect(stalls.length).toBeGreaterThan(20);
    const { people } = crowd.update({ x: 0, z: 0 }, 0, { clock: 100, hour: 17, budget: D.LEVELS.normal });
    expect(people.filter((p) => p.near === "stop").length).toBeGreaterThan(4);
    expect(people.filter((p) => p.near === "stall").length).toBeGreaterThan(4);
    expect(people.filter((p) => !p.moving).length).toBeGreaterThan(10);
    expect(people.filter((p) => p.moving).length).toBeGreaterThan(people.length * 0.4);
  });

  test("the hotspots are the surveyed places", () => {
    const pois = Object.fromEntries(survey.pois.map((p) => [p.name, [p.point[0], -p.point[1]]]));
    for (const spot of C.HOTSPOTS) {
      if (!pois[spot.name]) continue;
      expect(Math.hypot(spot.at[0] - pois[spot.name][0], spot.at[1] - pois[spot.name][1])).toBeLessThan(1);
    }
    expect(C.HOTSPOTS.filter((s) => pois[s.name]).length).toBeGreaterThan(9);
  });

  test("crossers wait for a gap and step between stopped vehicles", () => {
    const slot = { x: 0, z: 0, dx: 0, dz: -1, width: 7, room: 20 };
    // a cng 15 m away doing 8 m/s cannot stop in time: wait.
    const fast = { x: -1.6, z: 15, dx: 0, dz: -1, speed: 8, halfLength: 1.5, halfWidth: 0.7 };
    expect(C.crossingClear(slot, 0, [fast])).toBe(false);
    // the same cng already past the crossing: go.
    expect(C.crossingClear(slot, 0, [{ ...fast, z: -6 }])).toBe(true);
    // a bus stopped across the line blocks it, but there is room four metres along.
    const bus = { x: -1.6, z: 0, dx: 0, dz: -1, speed: 0, halfLength: 4.2, halfWidth: 1.2 };
    expect(C.crossingClear(slot, 0, [bus])).toBe(false);
    expect(C.crossingClear(slot, -6, [bus])).toBe(true);
    // the player's own car counts too.
    expect(C.crossingClear(slot, 0, [], { carX: 1.6, carZ: 12, carHeading: 0, speed: 9 })).toBe(false);
  });

  test("people step out of the way of the player's moving car", () => {
    const driver = { carX: 0, carZ: 0, carHeading: 0, speed: 8 };
    // heading 0 drives toward -z.
    const people = [{ x: 0.4, z: -4, yaw: 0 }, { x: -1, z: -6, yaw: 0 }, { x: 0, z: 8, yaw: 0 }, { x: 5, z: -4, yaw: 0 }];
    C.dodge(people, driver);
    expect(Math.abs(people[0].x)).toBeGreaterThanOrEqual(2.2 - 1e-9);
    expect(Math.abs(people[1].x)).toBeGreaterThanOrEqual(2.2 - 1e-9);
    expect(people[2].x).toBe(0);
    expect(people[3].x).toBe(5);
    // parked or crawling, nobody moves.
    const still = [{ x: 0.2, z: -3, yaw: 0 }];
    C.dodge(still, { ...driver, speed: 0.5 });
    expect(still[0].x).toBe(0.2);
  });

  test("vehicles yield to a person crossing mid-block", () => {
    const avenue = [{ name: "Test Avenue", one: false, width: 7, points: [[0, 600], [0, -600]] }];
    const flow = trafficFlow(avenue, [], [], 6, [], F.createFleet({ batch: () => ({}), add() {}, cars: 1 }).assign);
    let fleet = flow.update(focus, 0, null, 12);
    // stand a crosser in the middle of the road, just ahead of the nearest vehicle.
    const lead = fleet.reduce((a, b) => (Math.abs(a.z) < Math.abs(b.z) ? a : b));
    const person = { x: lead.x, z: lead.z + lead.dz * 18, y: 0.022, moving: false, yaw: 0, path: { crossing: true } };
    for (let i = 0; i < 300; i++) fleet = flow.update(focus, 1 / 30, null, 12, [person]);
    const gap = (person.x - lead.x) * lead.dx + (person.z - lead.z) * lead.dz;
    expect(gap).toBeGreaterThan(lead.halfLength + 0.3);
    expect(lead.speed).toBeLessThan(0.5);
  });
});

describe("street life and figures", () => {
  test("every outfit is a single low-poly figure with parts and limbs", () => {
    for (const name of P.OUTFIT_NAMES) {
      const g = P.OUTFITS[name]();
      g.computeBoundingBox();
      const b = g.boundingBox;
      expect(b.max.y).toBeGreaterThan(1.6);
      expect(b.max.y).toBeLessThan(1.78);
      expect(b.min.y).toBeGreaterThanOrEqual(-0.001);
      expect(g.attributes.position.count).toBeLessThan(2600);
      const parts = new Set(g.attributes.part.array),
        limbs = new Set(g.attributes.limb.array);
      expect(parts.has(P.PART.skin) && parts.has(P.PART.top)).toBe(true);
      expect([...limbs].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
    }
    // varied palettes: a street of a hundred people wears many colours.
    const tops = new Set();
    for (let id = 0; id < 100; id++) tops.add(P.clothe(P.outfitFor(id, 10), id)[1].getHexString());
    expect(tops.size).toBeGreaterThan(20);
    // more panjabis by a mosque, no school uniforms at night.
    const share = (hour, near, kind) => Array.from({ length: 2000 }, (_, id) => P.outfitFor(id, hour, near)).filter((k) => k === kind).length;
    expect(share(13, "mosque", "panjabi")).toBeGreaterThan(share(13, "", "panjabi") * 2);
    expect(share(22, "", "school")).toBe(0);
    expect(share(8, "", "school")).toBeGreaterThan(80);
  });

  test("stalls, carts and rickshaw ranks stand off buildings and away from the kerb", () => {
    const square = [[-20, 4], [20, 4], [20, 30], [-20, 30]];
    const road = { name: "Road 1", one: false, width: 6, points: [[-200, 0], [200, 0]] };
    const open = L.stallSites([road]);
    const blocked = L.stallSites([road], { buildings: [square] });
    expect(open.length).toBeGreaterThan(6);
    expect(blocked.length).toBeLessThan(open.length);
    for (const s of open) {
      const off = Math.abs(s.z);
      expect(off).toBeGreaterThan(road.width / 2 + 2.5);
      expect(new Set(open.map((s) => s.kind)).size).toBe(4);
    }
    for (const make of [L.teaStall, L.fruitCart, L.snackCart]) {
      const g = make(1);
      g.computeBoundingBox();
      expect(g.boundingBox.max.y).toBeLessThan(2.7);
      expect(g.attributes.position.count).toBeLessThan(12000);
    }
  });
});

describe("performance budget", () => {
  // a scene with a sidewalk, the dhaka traffic and the crowd at each setting.
  function world(level) {
    D.density.set(level);
    const scene = new T.Scene();
    const district = { roads: gulshan, buildings: [] };
    const traffic = createTraffic(scene, district, [], { sites: [] }, []);
    const inner = { update: () => false, people: [], count: 0, dispose() {}, reset() {} };
    const crowd = place.createCrowd(inner, { scene, district, footways: null, view: { dataset: {} } });
    const pose = { x: -56, z: 20, carX: -56, carZ: 20, carHeading: 0, speed: 0, spectating: true };
    return { scene, traffic, crowd, pose };
  }
  const results = {};
  for (const level of D.ORDER)
    test(`${level}: instances and draw calls stay inside the budget`, () => {
      const { scene, traffic, crowd, pose } = world(level);
      let ms = 0,
        frames = 0;
      // fill the street, then time ordinary frames.
      for (let i = 0; i < 160; i++) {
        crowd.update(pose, 1 / 4, null, 18, false);
        traffic.update(pose, 1 / 4, null, 18, crowd.people, [], false);
      }
      for (let i = 0; i < 400; i++) {
        const start = performance.now();
        crowd.update(pose, 1 / 30, null, 18, false);
        traffic.update(pose, 1 / 30, null, 18, crowd.people, [], false);
        if (i >= 100) {
          ms += performance.now() - start;
          frames++;
        }
      }
      const meshes = [];
      scene.traverse((o) => o.isInstancedMesh && meshes.push(o));
      const drawn = meshes.filter((m) => m.visible && m.count > 0);
      // every batch stays within its own buffer, or webgl rejects the draw.
      for (const m of meshes) expect(m.count).toBeLessThanOrEqual(m.instanceMatrix.count);
      const instances = drawn.reduce((n, m) => n + m.count, 0);
      const people = drawn.filter((m) => m.name.startsWith("crowd-") && !/umbrellas|shadows/.test(m.name)).reduce((n, m) => n + m.count, 0);
      const budget = D.LEVELS[level];
      expect(traffic.count).toBeLessThanOrEqual(budget.vehicles);
      expect(people).toBeLessThanOrEqual(budget.people);
      expect(people).toBeGreaterThan(budget.people * 0.4);
      // one draw per batch: traffic, six outfits, shadows and the stalls.
      expect(drawn.length).toBeLessThanOrEqual(48);
      // the crowd and stalls add only a handful of draws to the traffic.
      const extra = drawn.filter((m) => /^(crowd|life)-/.test(m.name)).length;
      expect(extra).toBeLessThanOrEqual(14);
      results[level] = { vehicles: traffic.count, people, draws: drawn.length, instances, ms: +(ms / frames).toFixed(2) };
      // a frame of ambient simulation must leave the renderer most of 16 ms.
      // measured on a heavily loaded laptop: about 0.3 to 2.5 ms; the bound
      // allows for test runners sharing the machine.
      expect(ms / frames).toBeLessThan(12);
      traffic.dispose();
      crowd.dispose();
    });
  afterAll(() => console.log("dhaka street budget at 18:00 near gulshan 1:", JSON.stringify(results)));
});
