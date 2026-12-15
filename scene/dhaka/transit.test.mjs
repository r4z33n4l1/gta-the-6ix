import { afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck, testPlace } from "./stage-deck.mjs";

// mrt line 6, the buses and the expressway: the data the collector wrote, the
// simulated timetables and the modules the game loads.
const stage = stageDeck("transit", testPlace());
afterAll(() => stage.dispose());
const { line6 } = await import(stage.path("metro-line.js"));
const { busRoutes } = await import(stage.path("bus-routes.js"));
const { decks, lanes } = await import(stage.path("expressway-decks.js"));
const { lineService, metroHeadway } = await import(stage.path("line-service.js"));
const { metroLine, stationExits } = await import(stage.path("metro.js"));
const { busLines, kerbside } = await import(stage.path("bus.js"));
const { readLanes, laneHeights } = await import(stage.path("expressway.js"));
const { drawTransitLayer } = await import(stage.path("transit-map.js"));
const survey = JSON.parse(readFileSync(join(import.meta.dir, "dhaka.json"), "utf8"));
const bin = readFileSync(join(import.meta.dir, "deck/expressway.bin"));

// the playable rectangle in game metres: [north, east, south, west].
const BOUNDS = [-2900, -1950, 1550, 1750];
const inside = (x, z, m = 0) => x >= BOUNDS[0] - m && x <= BOUNDS[2] + m && z >= BOUNDS[1] - m && z <= BOUNDS[3] + m;
const roads = survey.roads.map((r) => r.points.map(([s, e]) => [s, -e]));
function streetDistance(x, z) {
  let best = Infinity;
  for (const pts of roads)
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1],
        [bx, bz] = pts[i];
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
      best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
    }
  return best;
}

test("line 6 runs uttara north to motijheel with its sixteen stations, named in both languages", () => {
  expect(line6.stations.map((s) => s.name)).toEqual([
    "Uttara North", "Uttara Center", "Uttara South", "Pallabi", "Mirpur 11", "Mirpur 10", "Kazipara", "Shewrapara",
    "Agargaon", "Bijoy Sarani", "Farmgate", "Karwan Bazar", "Shahbag", "Dhaka University", "Bangladesh Secretariat", "Motijheel",
  ]);
  for (const st of line6.stations) expect(st.bn).toMatch(/[ঀ-৿]/);
  const length = metroLine().route.length;
  expect(length).toBeGreaterThan(18500);
  expect(length).toBeLessThan(20500);
  // agargaon to shahbag lies west and south of the district.
  const line = metroLine();
  const agargaon = line.stations.find((s) => s.name === "Agargaon");
  expect(agargaon.z).toBeGreaterThan(3000);
  for (const st of line.stations) expect(stationExits(st).length).toBeGreaterThanOrEqual(4);
});

test("the metro timetable follows the published headways and is a pure function of the clock", () => {
  expect(metroHeadway(8 * 3600)).toBe(360);
  expect(metroHeadway(13 * 3600)).toBe(480);
  expect(metroHeadway(21.5 * 3600)).toBe(600);
  const { service, stations } = metroLine();
  // end to end in about 36 minutes, as the line's trains take.
  const trip = service.trips.get(1).duration;
  expect(trip / 60).toBeGreaterThan(30);
  expect(trip / 60).toBeLessThan(42);
  const clock = 9 * 3600 + 123.4;
  const a = service.running(clock).map((v) => service.state(v, clock));
  const b = service.running(clock).map((v) => service.state(v, clock));
  expect(a).toEqual(b);
  expect(a.length).toBeGreaterThan(8);
  for (const s of a) {
    expect(s.s).toBeGreaterThanOrEqual(0);
    expect(s.s).toBeLessThanOrEqual(service.length + 1e-6);
  }
  // the next train at agargaon toward motijheel arrives within one headway.
  const k = stations.findIndex((s) => s.name === "Agargaon");
  const call = service.nextCall(k, 1, clock);
  expect(call.arrive - clock).toBeLessThanOrEqual(360 + 40);
  const standing = service.state(call.vehicle, call.arrive + 5);
  expect(standing.stop).toBe(k);
  expect(standing.doors).toBeGreaterThan(0);
  // no trains in the small hours; the next one is the first of the morning.
  expect(service.running(3 * 3600)).toEqual([]);
  expect(service.nextCall(k, 1, 3 * 3600).arrive).toBeGreaterThan(7 * 3600);
});

test("trains move smoothly between stations and stop at each one", () => {
  const { service } = metroLine();
  const vehicle = { dir: -1, start: 10 * 3600 };
  let last = service.state(vehicle, vehicle.start).s;
  const called = new Set();
  for (let t = 0; t <= service.trips.get(-1).duration; t += 0.5) {
    const s = service.state(vehicle, vehicle.start + t);
    expect(Math.abs(s.s - last)).toBeLessThan(0.5 * 15 + 1e-3);
    expect(s.s).toBeLessThanOrEqual(last + 1e-6);
    if (s.stop >= 0) called.add(s.stop);
    last = s.s;
  }
  expect(called.size).toBe(16);
});

test("bus routes run through mapped stops on the district's own streets", () => {
  const names = busRoutes.map((r) => r.name);
  expect(names).toContain("Dhaka Chaka");
  expect(names.length).toBeGreaterThanOrEqual(3);
  for (const r of busRoutes) {
    expect(r.stops.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < r.stops.length; i++) expect(r.stops[i].s).toBeGreaterThan(r.stops[i - 1].s);
    for (const [x, z] of r.path.filter((_, i) => i % 7 === 0)) expect(streetDistance(x, z)).toBeLessThan(1);
  }
  for (const line of busLines()) {
    const clock = 15 * 3600;
    const running = line.service.running(clock);
    expect(running.length).toBeGreaterThan(0);
    // a bus keeps to the left of its street.
    const p = line.route.at(200);
    const k = kerbside(line.route, 200, 1);
    expect((k.x - p.x) * p.dz - (k.z - p.z) * p.dx).toBeGreaterThan(0);
  }
});

test("each expressway carriageway leaves a playable street, climbs, and returns to grade", () => {
  const parsed = readLanes(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  expect(parsed.length).toBe(lanes.length);
  const expressway = parsed.filter((l) => l.kind === "expressway");
  expect(expressway.length).toBe(3);
  for (const lane of parsed) {
    const [x, z, rise] = lane.rows[0];
    expect(rise).toBe(0);
    expect(lane.rows.at(-1)[2]).toBe(0);
    const peak = Math.max(...lane.rows.map((r) => r[2]));
    expect(peak).toBeGreaterThan(lane.kind === "bridge" ? 4 : 12);
    if (lane.kind === "expressway") {
      expect(inside(x, z)).toBe(true);
      expect(streetDistance(x, z)).toBeLessThan(3);
    }
    // no expressway ramp steeper than 8 %. the short humped bridges near
    // police plaza climb 4.6 m in under 50 m to clear the water taxi.
    for (let i = 1; i < lane.rows.length; i++) {
      const a = lane.rows[i - 1],
        b = lane.rows[i];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect(Math.abs(b[2] - a[2]) / run).toBeLessThan(lane.kind === "bridge" ? 0.17 : 0.08);
    }
    const ys = laneHeights(lane.rows, () => 1);
    expect(ys[0]).toBe(1);
  }
  expect(decks.length).toBeGreaterThan(10);
});

test("the map layer draws the expressway, the metro, the buses and the noka ghats", () => {
  const calls = [];
  const ctx = new Proxy(
    {},
    {
      get: (_, key) => (typeof key === "string" && !["lineWidth", "strokeStyle", "fillStyle", "font"].includes(key) ? (...args) => calls.push(key) : undefined),
      set: () => true,
    },
  );
  drawTransitLayer(ctx, { X: (z) => 400 - z * 0.1, Y: (x) => 300 + x * 0.1, scale: 0.1, w: 800, h: 600 });
  expect(calls.filter((c) => c === "stroke").length).toBeGreaterThan(20);
  expect(calls).toContain("fillText");
  // each noka ghat in view is a small hull.
  expect(calls.filter((c) => c === "quadraticCurveTo").length).toBeGreaterThanOrEqual(4);
});

test("only the regional boxes on the viaduct, the stations and the decks are cleared", async () => {
  const { clearsTransit } = await import(stage.path("transit-clearance.js"));
  const world = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(join(import.meta.dir, "region/world.json.gz")))));
  const cleared = world.buildings.filter(clearsTransit);
  expect(cleared.length / world.buildings.length).toBeLessThan(0.02);
  // a box straddling the line at karwan bazar goes; one a street away stays.
  const { stations } = metroLine();
  const kb = stations.find((s) => s.name === "Karwan Bazar");
  expect(clearsTransit([kb.x, kb.z, 20, 20])).toBe(true);
  expect(clearsTransit([kb.x + kb.dz * 80, kb.z - kb.dx * 80, 20, 20])).toBe(false);
  console.log("cleared", cleared.length, "of", world.buildings.length);
});
