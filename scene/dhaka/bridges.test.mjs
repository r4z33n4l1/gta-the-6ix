// the raised hatirjheel road decks: the water taxi passes under each one, the
// street under them is left out of the district bake, street traffic and the
// player's carriageways ride the same hump, and a car left at a jetty is parked
// in the street rather than on the pontoon or its gangway.
import { afterAll, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as T from "../../deck/three.js";
import { stageDeck, testPlace } from "./stage-deck.mjs";

const stage = stageDeck("bridges", testPlace(`import { roadDeckAt } from "./landmarks.js";\nplace.roadDeck = roadDeckAt;`));
afterAll(() => stage.dispose());
const L = await import(stage.path("landmarks.js"));
const W = await import(stage.path("water-service.js"));
const N = await import(stage.path("water-network.js"));
const R = await import(stage.path("water-routes.js"));
const { readLanes } = await import(stage.path("expressway.js"));
const { createTraffic } = await import(stage.path("traffic.js"));

const survey = JSON.parse(readFileSync(join(import.meta.dir, "dhaka.json"), "utf8"));
const bin = readFileSync(join(import.meta.dir, "deck/expressway.bin"));
const lanes = readLanes(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const raised = L.sites.filter((s) => s.group === "Hatirjheel bridges" && L.RAISED_ROADS[s.id]);
const { lines } = N.waterNetwork();
const taxi = lines.find((l) => l.id === "hatirjheel-west");

// a point d metres along a site's mapped line.
function along(site, d) {
  let walked = 0;
  for (let i = 0; i + 1 < site.line.length; i++) {
    const [ax, az] = site.line[i],
      [bx, bz] = site.line[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    if (walked + l >= d) return [ax + ((bx - ax) * (d - walked)) / l, az + ((bz - az) * (d - walked)) / l];
    walked += l;
  }
  return site.line.at(-1);
}

test("every road deck the water taxi crosses is raised, and its path clears each underside", () => {
  expect(raised.map((s) => s.id).sort()).toEqual(
    ["hatirjheel-gulshan-link", "hatirjheel-link-road", "hatirjheel-modhubag", "hatirjheel-plaza-road"].sort(),
  );
  const road = taxi.bridges.filter((b) => b.kind === "road");
  expect(road.map((b) => b.site).sort()).toEqual(raised.map((s) => s.id).sort());
  for (const b of road) {
    const site = L.sites.find((s) => s.id === b.site);
    // the taxi passes at the surface: the deck is above it, no dip.
    expect(b.soffit).toBeGreaterThan(W.WATER + taxi.class.height + 0.35 - 0.1);
    expect(taxi.dip((b.from + b.to) / 2)).toBeLessThan(0.1);
    // the boat's top, bobbing up, stays under the deck over its bow, middle and stern.
    const boat = { line: taxi, dir: 1, s: 0, clock: 0, number: 3, wake: 1 };
    let checked = 0;
    for (let s = b.from; s <= b.to; s += 0.5) {
      boat.s = s;
      const top = W.boatPose(boat).y + taxi.class.height + 0.06;
      for (const k of [-0.5, 0, 0.5]) {
        const q = taxi.sample(s + k * taxi.class.length);
        const soffit = L.bridgeSoffit(site, q.x, q.z);
        if (soffit === null) continue;
        checked++;
        expect(top).toBeLessThan(soffit);
      }
    }
    expect(checked).toBeGreaterThan(10);
  }
});

test("the leg from police plaza to gulshan lake passes under a bridge the status can name", () => {
  const plaza = taxi.stops.find((s) => s.jetty.id === "police-plaza").s;
  const lake = taxi.stops.find((s) => s.jetty.id === "gulshan-lake").s;
  const under = taxi.bridges.filter((b) => b.from > plaza && b.to < lake);
  expect(under.map((b) => b.site)).toEqual(expect.arrayContaining(["hatirjheel-link-road", "hatirjheel-plaza-road"]));
  // the ride's status reads "Under <name>" for the span the boat is beneath it.
  for (const b of under) expect(b.to - b.from).toBeGreaterThan(taxi.class.length);
  // and every mapped road bridge way the taxi's fairway crosses has a deck over it.
  const crossings = [];
  const pts = taxi.points;
  for (const way of survey.roads.filter((r) => r.bridge)) {
    const p = way.points.map(([x, e]) => [x, -e]);
    for (let i = 1; i < p.length; i++)
      for (let k = 1; k < pts.length; k++) {
        const hit = intersect(p[i - 1], p[i], pts[k - 1], pts[k]);
        if (hit) crossings.push({ id: way.id, hit });
      }
  }
  expect(crossings.length).toBeGreaterThan(3);
  const decked = crossings.map(({ id, hit }) => [id, raised.find((s) => L.bridgeSoffit(s, hit[0], hit[1]) !== null)?.osm.includes(id) ?? false]);
  expect(decked).toEqual(crossings.map(({ id }) => [id, true]));
});

function intersect([ax, az], [bx, bz], [cx, cz], [dx, dz]) {
  const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
  if (!den) return null;
  const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den;
  const u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [ax + (bx - ax) * t, az + (bz - az) * t] : null;
}

test("traffic, the player's carriageways and the drawn deck share one hump", () => {
  for (const site of raised) {
    const [x, z] = along(site, site.length / 2);
    const top = L.roadDeckAt(x, z);
    expect(top.y).toBeCloseTo(L.RAISED_ROADS[site.id], 1);
    expect(Math.abs(top.grade)).toBeLessThan(0.02);
    // beyond either end and a street away: at grade.
    const [ax, az] = site.line[0],
      [bx, bz] = site.line.at(-1);
    const l = Math.hypot(bx - ax, bz - az);
    const [tx, tz] = [(bx - ax) / l, (bz - az) / l];
    expect(L.roadDeckAt(ax - tx * 3, az - tz * 3)).toBeNull();
    expect(L.roadDeckAt(bx + tx * 3, bz + tz * 3)).toBeNull();
    expect(L.roadDeckAt(x - tz * 80, z + tx * 80)).toBeNull();
    // rust's carriageway rows over this deck rise with the drawn deck.
    const rows = lanes.filter((l) => l.kind === "bridge" && l.name === site.name).flatMap((l) => l.rows);
    expect(rows.length).toBeGreaterThan(20);
    for (const [rx, rz, rise] of rows) {
      const deck = L.roadDeckAt(rx, rz);
      if (deck) expect(Math.abs(deck.y - rise)).toBeLessThan(0.25);
    }
  }
});

test("each raised deck is drawn humped, not at grade", () => {
  // the drawn asphalt and deck over the middle of each span stand at the crest.
  const buckets = L.buildLandmarks();
  for (const site of raised) {
    const [x, z] = along(site, site.length / 2);
    let top = -Infinity;
    for (const g of buckets.solid) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3)
        if (Math.hypot(p[i] - x, p[i + 2] - z) < site.width / 2 + 1 && p[i + 1] < 6) top = Math.max(top, p[i + 1]);
    }
    expect([site.id, top > L.RAISED_ROADS[site.id] - 0.2]).toEqual([site.id, true]);
  }
});

test("street traffic climbs over a raised deck instead of driving through it", () => {
  const site = raised.find((s) => s.id === "hatirjheel-gulshan-link");
  const roads = survey.roads
    .filter((r) => r.points.some(([x, e]) => Math.hypot(x - site.x, -e - site.z) < 420))
    .map((r) => ({ ...r, points: r.points.map(([x, e]) => [x, -e]) }));
  const scene = new T.Scene();
  const traffic = createTraffic(scene, { roads, buildings: [] }, [], { sites: [] }, []);
  const pose = { x: site.x, z: site.z, carX: site.x, carZ: site.z, carHeading: 0, speed: 0, spectating: true };
  let lifted = 0,
    peak = 0;
  for (let i = 0; i < 2400; i++) {
    traffic.update(pose, 0.25, null, 12, [], [], false);
    for (const c of traffic.fleet) {
      const deck = L.roadDeckAt(c.x, c.z);
      if (!deck) {
        expect(c.roadY ?? 0).toBe(0);
        continue;
      }
      expect(c.roadY).toBeCloseTo(deck.y, 5);
      if (deck.y > 2) lifted++;
      peak = Math.max(peak, c.roadY);
    }
  }
  traffic.dispose();
  expect(lifted).toBeGreaterThan(0);
  expect(peak).toBeGreaterThan(3.5);
});

test("a car left at a jetty parks in the street, clear of the pontoon and gangway", () => {
  const roads = survey.roads.map((r) => ({ ...r, points: r.points.map(([x, e]) => [x, -e]) }));
  const [north, east, south, west] = [survey.bounds[0], -survey.bounds[3], survey.bounds[2], -survey.bounds[1]];
  const inDistrict = R.jetties.filter(({ landing: [x, z] }) => x > north && x < south && z > east && z < west);
  expect(inDistrict.map((j) => j.id).sort()).toEqual(["gulshan-lake", "police-plaza", "rampura"]);
  const world = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(join(import.meta.dir, "region/world.json.gz")))));
  const regional = world.roads
    .filter(([, , layer]) => !layer)
    .map(([, width, , , flat]) => ({ width, points: flat.flatMap((v, i) => (i % 2 ? [] : [[v, flat[i + 1]]])) }));
  const placed = [];
  for (const j of R.jetties) {
    const district = inDistrict.includes(j);
    const [x, z, h] = N.kerbArrival(j, district ? roads : []);
    const car = [x + Math.cos(h) * N.CAR_SIDE, z + Math.sin(h) * N.CAR_SIDE];
    // the car stands within a carriageway (the district's, else the regional
    // street the landing was surveyed on) that is not a deck.
    const streets = district ? roads : regional.filter((r) => r.points.some(([u, v]) => Math.abs(u - x) < 300 && Math.abs(v - z) < 300));
    const inside = streets.some((r) => r.points.some((p, i) => i > 0 && segment(car, r.points[i - 1], p) < r.width / 2 - 0.6));
    placed.push([j.id, inside, L.roadDeckAt(...car) === null]);
    const [bx, bz] = j.berth;
    if (!district) continue;
    // the gangway runs from the pontoon toward the landing, at most 22 m.
    const d = Math.hypot(j.landing[0] - bx, j.landing[1] - bz);
    const [ux, uz] = [(j.landing[0] - bx) / d, (j.landing[1] - bz) / d];
    const start = 3.2 / 2 + 0.4 + 3.6;
    const end = start + Math.min(22, Math.max(4, d - start));
    const a = [bx + ux * start, bz + uz * start],
      b = [bx + ux * end, bz + uz * end];
    expect(segment(car, a, b)).toBeGreaterThan(0.8 + 1.2);
  }
  expect(placed).toEqual(R.jetties.map((j) => [j.id, true, true]));
});

function segment([x, z], [ax, az], [bx, bz]) {
  const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
  return Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
}

// the baked district, once ./play-city dhaka has staged and built it (ci.mjs
// runs the unit tests after the build). the lake in deck/district.json is the
// mapped water less the street surface around it (layout.coast), so open water
// across the middle of a deck means no street surface, kerb or pavement is left
// there. no lamp, bollard or parked car stands on the deck's ground either.
const built = join(process.env.DRIVE_BUILDS || join(import.meta.dir, "../../target/cache/build"), "dhaka-drive");
// an older local build has no landmark plan; only a build from this tree can be checked.
test.skipIf(!existsSync(join(built, "scene/geography/landmark-plan.json")))("no district road surface remains under a raised deck", () => {
  const plan = JSON.parse(readFileSync(join(built, "scene/geography/landmark-plan.json"), "utf8"));
  expect(plan.decks.map((d) => d.id).sort()).toEqual(raised.map((s) => s.id).sort());
  const district = JSON.parse(readFileSync(join(built, "deck/district.json"), "utf8"));
  const [north, east, south, west] = district.bounds;
  const wet = (x, z) => district.water.some((ring) => inside(ring, x, z));
  const inDistrict = raised.filter((s) => s.line.every(([x, z]) => x > north && x < south && z > east && z < west));
  // the gulshan link and the two police plaza decks are in the district; modhubag is regional.
  expect(inDistrict.map((s) => s.id).sort()).toEqual(["hatirjheel-gulshan-link", "hatirjheel-link-road", "hatirjheel-plaza-road"]);
  for (const site of inDistrict) {
    // where the taxi passes under it, across the deck's full width.
    const crossing = taxi.bridges.find((b) => b.site === site.id);
    const p = taxi.sample((crossing.from + crossing.to) / 2);
    const top = L.roadDeckAt(p.x, p.z);
    expect(top).not.toBeNull();
    const dry = [];
    for (let k = -1; k <= 1; k += 0.25) {
      const [x, z] = [p.x - top.tz * k * (site.width / 2), p.z + top.tx * k * (site.width / 2)];
      if (!wet(x, z)) dry.push([site.id, k]);
    }
    expect(dry).toEqual([]);
    // nothing of the street's furniture on the deck's ground.
    const standing = [...district.props.map((q) => [q.kind, q.x, q.z]), ...district.obstacles.map(([x, z]) => ["obstacle", x, z])]
      .filter(([, x, z]) => L.roadDeckAt(x, z) && L.roadDeckAt(x, z).y > 0.6);
    expect(standing).toEqual([]);
  }
});

function inside(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i],
      [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}
