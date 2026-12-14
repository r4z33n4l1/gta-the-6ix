import { afterAll, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// the deck is staged flat, so stage the water modules beside the shared three.js.
const root = join(import.meta.dir, "../..");
const stage = mkdtempSync(join(tmpdir(), "dhaka-water-"));
copyFileSync(join(root, "deck/three.js"), join(stage, "three.js"));
for (const name of ["landmarks.js", "landmarks-city.js", "water-routes.js", "water-service.js", "water-network.js", "boats.js"])
  copyFileSync(join(import.meta.dir, "deck", name), join(stage, name));
const R = await import(join(stage, "water-routes.js"));
const W = await import(join(stage, "water-service.js"));
const N = await import(join(stage, "water-network.js"));
const L = await import(join(stage, "landmarks.js"));
afterAll(() => rmSync(stage, { recursive: true, force: true }));

function inside(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i],
      [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}
const wet = (x, z) =>
  R.water.some((area) => area.polygons.some(([outer, ...holes]) => inside(outer, x, z) && !holes.some((h) => inside(h, x, z))));
const { lines, scenery } = N.waterNetwork();
const jetty = (id) => R.jetties.find((j) => j.id === id);

test("the data is openstreetmap's, credited and pinned to mapped ids", () => {
  expect(R.credit).toBe("© OpenStreetMap contributors");
  for (const j of R.jetties) expect(j.osm).toMatch(/^[nw]\d+$/);
  for (const l of [...R.lines, ...R.scenery]) for (const id of l.osm) expect(id).toMatch(/^w\d+$/);
  // the four hatirjheel water taxi terminals and sadarghat on the buriganga.
  for (const id of ["police-plaza", "rampura", "fdc", "gulshan-lake", "sadarghat"]) expect(jetty(id)).toBeDefined();
  expect(jetty("police-plaza").bn).toBe("পুলিশ প্লাজা");
  expect(jetty("sadarghat").bn).toBe("সদরঘাট");
});

test("jetties sit where openstreetmap maps them", () => {
  // independent fixes from the mapped terminals, projected like the regional pack.
  const fixes = { "police-plaza": [23.7723, 90.4157], rampura: [23.7683, 90.422], fdc: [23.7553, 90.4025], "gulshan-lake": [23.7804, 90.4202] };
  for (const [id, [lat, lon]] of Object.entries(fixes)) {
    const [x, z] = L.project(lat, lon);
    expect(Math.hypot(jetty(id).x - x, jetty(id).z - z)).toBeLessThan(25);
  }
  // hatirjheel lies between gulshan and karwan bazar; sadarghat on the buriganga to the south.
  for (const id of ["police-plaza", "rampura", "fdc"]) {
    expect(jetty(id).x).toBeGreaterThan(L.project(23.78, 0)[0]);
    expect(jetty(id).x).toBeLessThan(L.project(23.75, 0)[0]);
  }
  expect(jetty("sadarghat").x).toBeGreaterThan(L.project(23.712, 0)[0]);
});

test("every route stays inside the mapped water polygons", () => {
  for (const line of [...lines, ...scenery]) {
    const berths = line.stops.map((s) => s.jetty.berth);
    let dry = 0;
    for (let s = 0; s <= line.length; s += 2) {
      const p = line.sample(s);
      if (wet(p.x, p.z)) continue;
      // a berth may be mapped on a pontoon at the bank.
      if (berths.some(([x, z]) => Math.hypot(p.x - x, p.z - z) < 12)) continue;
      dry++;
    }
    expect({ line: line.id, dry }).toEqual({ line: line.id, dry: 0 });
  }
});

test("boats keeping to starboard stay on the water too", () => {
  for (const line of [...lines, ...scenery]) {
    for (const dir of [1, -1]) {
      let dry = 0;
      const boat = { line, dir, s: 0, clock: 0, number: 1, wake: 0 };
      for (let s = 0; s <= line.length; s += 3) {
        boat.s = s;
        const p = W.boatPose(boat);
        // the beam's outer edge on the starboard side.
        const half = line.class.beam / 2;
        const ex = p.x - p.dz * half,
          ez = p.z + p.dx * half;
        if (!wet(p.x, p.z) || !wet(ex, ez)) {
          if (line.stops.some(({ jetty: j }) => Math.hypot(p.x - j.berth[0], p.z - j.berth[1]) < 15)) continue;
          dry++;
        }
      }
      expect({ line: line.id, dir, dry }).toEqual({ line: line.id, dir, dry: 0 });
    }
  }
});

test("stops snap to their jetties, in order along each line", () => {
  for (const line of lines) {
    expect(line.stops.length).toBeGreaterThanOrEqual(2);
    let last = -1;
    for (const { s, jetty: j } of line.stops) {
      expect(s).toBeGreaterThan(last);
      last = s;
      const p = line.sample(s);
      // the boat comes alongside the berth, which is beside the mapped terminal.
      expect(Math.hypot(p.x - j.berth[0], p.z - j.berth[1])).toBeLessThan(1);
      expect(Math.hypot(j.berth[0] - j.x, j.berth[1] - j.z)).toBeLessThan(60);
      expect(wet(...j.berth)).toBe(true);
    }
    // a line runs from its first jetty to its last.
    expect(line.stops[0].s).toBeLessThan(1);
    expect(line.length - line.stops.at(-1).s).toBeLessThan(1);
  }
});

test("each jetty lands you at the kerb of a dry street", () => {
  for (const j of R.jetties) {
    const [x, z, heading] = j.landing;
    expect(wet(x, z)).toBe(false);
    expect(Math.hypot(x - j.berth[0], z - j.berth[1])).toBeLessThan(90);
    expect(Math.abs(heading)).toBeLessThanOrEqual(Math.PI + 1e-6);
    // not on a hatirjheel bridge deck.
    expect(L.landmarkAt(x, z)).toBeNull();
  }
});

test("the water taxi passes under the hatirjheel bridges it crosses", () => {
  const west = lines.find((l) => l.id === "hatirjheel-west");
  const crossed = west.bridges.map((b) => b.site);
  expect(crossed).toContain("hatirjheel-modhubag");
  expect(crossed).toContain("hatirjheel-gulshan-link");
  expect(crossed).toContain("hatirjheel-walk-middle");
  for (const line of lines) {
    const boat = { line, dir: 1, s: 0, clock: 0, number: 3, wake: 1 };
    for (const b of line.bridges) {
      const site = L.sites.find((s) => s.id === b.site);
      for (let s = b.from; s <= b.to; s += 0.5) {
        boat.s = s;
        // the highest point of the boat, bobbing up, against the deck over its centre and ends.
        const p = W.boatPose(boat);
        const top = p.y + line.class.height + 0.06;
        for (const k of [-0.5, 0, 0.5]) {
          const q = line.sample(s + k * line.class.length);
          const soffit = L.bridgeSoffit(site, q.x, q.z);
          if (soffit !== null) expect(top).toBeLessThan(soffit);
        }
      }
    }
    // the footbridge arches clear the taxi without a dip.
    for (const b of line.bridges.filter((b) => b.kind === "foot")) {
      expect(b.soffit).toBeGreaterThan(W.WATER + line.class.height + 0.35);
      expect(line.dip((b.from + b.to) / 2)).toBe(0);
    }
  }
});

test("a ride is the same for the same steps, and calls at every stop", () => {
  const ride = () => {
    const { lines, service } = N.waterNetwork();
    const line = lines.find((l) => l.id === "hatirjheel-west");
    const boat = service.board(line, 0, 1);
    const calls = [];
    const trace = [];
    for (let i = 0; i < 60 * 60 * 45; i++) {
      service.update(1 / 60);
      if (boat.arrived) calls.push([line.stops[boat.called].jetty.id, Math.round(i / 60)]);
      if (i % 600 === 0) trace.push(boat.s.toFixed(3), boat.speed.toFixed(3));
      if (calls.length === 4) break;
    }
    return { calls, trace, fleet: service.fleet.map((b) => b.s.toFixed(2)).join() };
  };
  const a = ride(),
    b = ride();
  expect(a).toEqual(b);
  // fdc -> police plaza -> gulshan lake, then back to police plaza and fdc.
  expect(a.calls.map(([id]) => id)).toEqual(["police-plaza", "gulshan-lake", "police-plaza", "fdc"]);
  // about 3.6 km at up to 22 km/h with a slow passage under three bridges.
  const [, first] = a.calls[0];
  expect(first).toBeGreaterThan(400);
  expect(first).toBeLessThan(900);
});

test("boats on a line never run off it and never stall", () => {
  const { service } = N.waterNetwork();
  const moved = new Map(service.fleet.map((b) => [b, 0]));
  for (let i = 0; i < 60 * 600; i++) {
    const before = service.fleet.map((b) => b.s);
    service.update(1 / 30);
    service.fleet.forEach((b, k) => moved.set(b, moved.get(b) + Math.abs(b.s - before[k])));
    for (const b of service.fleet) {
      expect(b.s).toBeGreaterThanOrEqual(-0.01);
      expect(b.s).toBeLessThanOrEqual(b.line.length + 0.01);
    }
  }
  for (const [b, distance] of moved) expect(distance).toBeGreaterThan(b.line.class.cruise * 60);
});

test("the boats are built from primitives with no textures", async () => {
  const B = await import(join(stage, "boats.js"));
  const kit = B.createBoatKit();
  for (const kind of ["taxi", "launch", "crossing"]) {
    const { parts, top } = kit.model(kind, "#0f7c8c");
    expect(parts.length).toBeGreaterThan(1);
    // the tallest part stays near the class height that bridges are checked against.
    expect(Math.abs(top - W.KINDS[kind].height)).toBeLessThan(0.6);
    for (const [, g] of parts) {
      expect(g.getAttribute("uv")).toBeUndefined();
      g.computeBoundingBox();
      expect(g.boundingBox.max.z).toBeLessThan(W.KINDS[kind].length / 2 + 1.6);
      expect(g.boundingBox.max.y).toBeLessThan(W.KINDS[kind].height + 0.6);
    }
  }
  for (const m of Object.values(kit.materials)) expect(m.map ?? null).toBeNull();
  const surface = kit.surface(R.water);
  expect(surface.geometry.getAttribute("position").count).toBeGreaterThan(300);
  kit.dispose();
});
