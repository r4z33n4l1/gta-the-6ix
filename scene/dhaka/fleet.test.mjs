// the dhaka fleet is staged flat beside deck/three.js. stage a copy of the shared
// deck with a dhaka location in a temporary folder, as the city build does.
import { afterAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const deck = join(import.meta.dir, "../../deck");
const stage = mkdtempSync(join(tmpdir(), "dhaka-fleet-"));
for (const name of readdirSync(deck))
  if (/\.(js|json)$/.test(name) && name !== "location.js") cpSync(join(deck, name), join(stage, name));
cpSync(join(import.meta.dir, "deck/fleet.js"), join(stage, "fleet.js"));
writeFileSync(
  join(stage, "location.js"),
  `import { createFleet } from "./fleet.js";
export const place = { title: "Dhaka test", city: "Dhaka", plate: "DHAKA", prefixes: ["DH"], key: "dhaka-test",
  latitude: 23.81, longitude: 90.41, timeZone: "Asia/Dhaka", taxis: false, surveys: false, createFleet };`,
);
afterAll(() => rmSync(stage, { recursive: true, force: true }));

// canvas textures need a document. a drawing context that accepts every call
// is enough for the plates and pavement maps that traffic.js makes.
const context = new Proxy({}, { get: (_, key) => (key === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}) , set: () => true });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };

const T = await import(join(stage, "three.js"));
const F = await import(join(stage, "fleet.js"));

function box(geometry) {
  geometry.computeBoundingBox();
  return geometry.boundingBox;
}
function colours(geometry) {
  const c = geometry.attributes.color,
    seen = new Set();
  for (let i = 0; i < c.count; i++) seen.add([c.getX(i), c.getY(i), c.getZ(i)].map((v) => v.toFixed(3)).join());
  return seen;
}
// vertices inside an axis aligned region, for checking where parts were put.
function inside(geometry, [x0, y0, z0], [x1, y1, z1]) {
  const p = geometry.attributes.position;
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1) n++;
  }
  return n;
}
function finite(geometry) {
  for (const name of ["position", "normal", "color"]) {
    const a = geometry.attributes[name].array;
    for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  }
  return true;
}

test("a pedal rickshaw has a rider, a decorated hood, rear art and room for three wheels", () => {
  for (const [i, palette] of F.rickshawPalettes.entries()) {
    const g = F.rickshaw(palette, i + 1);
    expect(finite(g)).toBe(true);
    const b = box(g);
    // about 2.6 m long, 1.2 m wide and two metres to the top of the hood.
    expect(b.max.z - b.min.z).toBeGreaterThan(2.1);
    expect(b.max.z - b.min.z).toBeLessThan(F.kinds.rickshaw.length);
    expect(b.max.x - b.min.x).toBeLessThan(F.kinds.rickshaw.width + 0.08);
    expect(b.max.y).toBeGreaterThan(1.9);
    expect(b.max.y).toBeLessThan(2.1);
    expect(b.min.y).toBeGreaterThan(0.2);
    // symmetric about the centre line, apart from the chain, bell and bag.
    expect(Math.abs(b.max.x + b.min.x)).toBeLessThan(0.08);
    // the rider's head sits above the saddle, ahead of the hood.
    expect(inside(g, [-0.15, 1.6, 0.55], [0.15, 1.9, 0.9])).toBeGreaterThan(40);
    // the hood covers the bench and the art faces the traffic behind.
    expect(inside(g, [-0.6, 1.85, -0.8], [0.6, 2.1, -0.2])).toBeGreaterThan(30);
    expect(inside(g, [-0.42, 0.4, -0.95], [0.42, 0.86, -0.9])).toBeGreaterThan(150);
    // it is colourful: hood stripes, frame, seat, art and rider.
    expect(colours(g).size).toBeGreaterThan(14);
    expect(g.attributes.position.count).toBeLessThan(16000);
  }
  const wheel = F.spokedWheel(F.rickshawGeometry.radius);
  const b = box(wheel);
  expect(b.max.y).toBeCloseTo(F.rickshawGeometry.radius + 0.004, 1);
  expect(b.max.y + b.min.y).toBeCloseTo(0, 2);
  expect(b.max.x - b.min.x).toBeLessThan(0.16);
  // sixteen spokes, each a thin triangular bar between hub and rim.
  expect(inside(wheel, [-0.06, -0.2, -0.2], [0.06, 0.2, 0.2])).toBeGreaterThan(16 * 12);
});

test("legs and the crank pivot where the rider pedals", () => {
  const leg = box(F.riderLeg());
  const [, hipY] = F.rickshawGeometry.hip;
  const [, crankY] = F.rickshawGeometry.crank;
  // the foot reaches down to the pedal circle around the crank.
  expect(hipY + leg.min.y).toBeGreaterThan(crankY - 0.25);
  expect(hipY + leg.min.y).toBeLessThan(crankY + 0.05);
  const crank = box(F.crank());
  expect(crank.max.y).toBeGreaterThan(0.17);
  expect(crank.min.y).toBeLessThan(-0.17);
});

test("a cng auto rickshaw is green, caged and carries a spare wheel", () => {
  for (const palette of F.cngPalettes) {
    const g = F.cng(palette);
    expect(finite(g)).toBe(true);
    const b = box(g);
    expect(b.max.z - b.min.z).toBeGreaterThan(2.6);
    expect(b.max.z - b.min.z).toBeLessThan(F.kinds.cng.length + 0.1);
    expect(b.max.y).toBeGreaterThan(1.65);
    expect(b.max.y).toBeLessThan(1.85);
    // mostly green: count the vertices whose colour is the body colour.
    const body = new T.Color(palette.body),
      c = g.attributes.color;
    let green = 0;
    for (let i = 0; i < c.count; i++) if (Math.abs(c.getX(i) - body.r) + Math.abs(c.getY(i) - body.g) < 0.002) green++;
    expect(green / c.count).toBeGreaterThan(0.08);
    expect(body.g).toBeGreaterThan(body.r * 2);
    // grille bars on both sides and the spare wheel behind.
    expect(inside(g, [0.6, 0.5, -0.5], [0.7, 1.6, 0.9])).toBeGreaterThan(13 * 30);
    expect(inside(g, [-0.6, 0.5, -0.5], [-0.6 + 0.1, 1.6, 0.9]) + inside(g, [-0.7, 0.5, -0.5], [-0.6, 1.6, 0.9])).toBeGreaterThan(13 * 30);
    expect(inside(g, [-0.3, 0.7, -1.55], [0.3, 1.3, -1.36])).toBeGreaterThan(50);
  }
});

test("local buses are long, painted, dented, with doors on the kerb side", () => {
  for (const [i, livery] of F.busLiveries.entries()) {
    const g = F.bus(livery, i + 11);
    expect(finite(g)).toBe(true);
    const b = box(g);
    expect(b.max.z - b.min.z).toBeGreaterThan(8.2);
    // the mirrors on their arms reach a little ahead of the bumper.
    expect(b.max.z - b.min.z).toBeLessThan(F.kinds.bus.length + 0.35);
    expect(b.max.y).toBeGreaterThan(2.9);
    expect(b.max.y).toBeLessThan(3.4);
    expect(colours(g).size).toBeGreaterThan(14);
    // the doorways open on +x only, which is the kerb side when keeping left.
    const dark = new T.Color(0x121416),
      p = g.attributes.position,
      c = g.attributes.color;
    let left = 0,
      right = 0;
    for (let k = 0; k < c.count; k++)
      if (Math.abs(c.getX(k) - dark.r) < 0.001 && Math.abs(c.getZ(k) - dark.b) < 0.001) p.getX(k) > 0 ? left++ : right++;
    expect(left).toBeGreaterThan(0);
    expect(right).toBe(0);
    // the wheel arches stay open for the instanced wheels.
    const { front, rear, radius, track } = F.busGeometry;
    for (const z of [front, rear]) expect(inside(g, [track - 0.13, 0.2, z - 0.3], [track + 0.13, radius + 0.3, z + 0.3])).toBe(0);
    expect(g.attributes.position.count).toBeLessThan(20000);
  }
});

test("kinds follow a stable mix and slow rickshaws keep to a pedalling pace", () => {
  const counts = {};
  for (let id = 0; id < 2000; id++) counts[F.pick(id)] = (counts[F.pick(id)] ?? 0) + 1;
  expect(counts.rickshaw / 2000).toBeGreaterThan(0.36);
  expect(counts.cng / 2000).toBeGreaterThan(0.24);
  expect(counts.bus / 2000).toBeGreaterThan(0.09);
  expect(counts.car / 2000).toBeGreaterThan(0.1);
  for (let id = 0; id < 200; id++) expect(F.pick(id, false)).not.toBe("car");
  expect(F.pick(7)).toBe(F.pick(7));

  const fleet = F.createFleet({ batch: () => ({}), add() {}, capacity: 4, cars: 0 });
  for (let id = 0; id < 60; id++) {
    const c = { id, free: 12.5 };
    const kind = fleet.assign(c);
    expect(fleet.assign(c)).toBe(kind);
    if (kind === "rickshaw") expect(c.free).toBeLessThan(4.5);
    if (kind === "bus") expect(c.halfLength).toBeGreaterThan(4);
    expect(c.free).toBeLessThanOrEqual(12.5);
  }
});

test("each kind draws its body, turning wheels, pedalling legs and lamps", () => {
  const meshes = [];
  const batch = (geometry, material, n) => {
    const mesh = { geometry, material, n, calls: [] };
    meshes.push(mesh);
    return mesh;
  };
  const add = (mesh, tint, x, y, z, angle = 0, scale = 1) => mesh.calls.push({ tint, x, y, z, angle, scale });
  const fleet = F.createFleet({ batch, add, capacity: 32, cars: 1 });
  const ctx = { seconds: 0.2, lights: 1, frontColor: new T.Color(1, 1, 1), backColor: new T.Color(1, 0, 0) };
  const find = (kind) => {
    for (let id = 0; ; id++) if (F.pick(id) === kind) return { id, s: 3, indicator: 1, free: 10 };
  };
  const total = () => meshes.reduce((n, m) => n + m.calls.length, 0);
  expect(fleet.draw(find("car"), ctx)).toBe(null);
  expect(total()).toBe(0);

  const r = find("rickshaw");
  const spec = fleet.draw(r, ctx);
  expect(spec).toBe(F.kinds.rickshaw);
  const wheels = meshes.find((m) => m.calls.length === 3);
  expect(wheels.calls.map((c) => c.angle)).toEqual([3 / 0.34, 3 / 0.34, 3 / 0.34]);
  const legs = meshes.filter((m) => m.calls.length === 2 && m.calls[0].x < 0 && m.calls[1].x > 0)[0];
  expect(legs.calls[0].angle).not.toBeCloseTo(legs.calls[1].angle, 3);
  const before = legs.calls.map((c) => c.angle);
  fleet.draw({ ...r, s: 3.4 }, ctx);
  expect(legs.calls.slice(2).map((c) => c.angle)).not.toEqual(before);

  for (const m of meshes) m.calls.length = 0;
  expect(fleet.draw(find("bus"), ctx).length).toBeGreaterThan(8);
  // one body, four wheels, two headlamps, two tail lamps and both indicators.
  expect(total()).toBe(1 + 4 + 4 + 2);
  for (const m of meshes) m.calls.length = 0;
  expect(fleet.draw(find("cng"), ctx).spill).toBe(true);
  expect(total()).toBe(1 + 3 + 3 + 1);
  // every mesh stays within its instance budget for a full street of one kind.
  for (const m of meshes) expect(m.n).toBeGreaterThanOrEqual(32);
});

test("contacts use each vehicle's footprint and weight", async () => {
  const { contact, transfer } = await import(join(stage, "traffic-contact.js"));
  const fleet = F.createFleet({ batch: () => ({}), add() {}, cars: 1 });
  const of = (kind) => {
    for (let id = 0; ; id++) if (F.pick(id) === kind) return id;
  };
  const driver = { carX: 0, carZ: 0, carHeading: 0, speed: 12, vehicle: "gt" };
  // a bus 6.4 m ahead still touches. a car at that distance would not.
  const bus = { id: of("bus"), x: 0, z: -6.4, dx: 0, dz: -1, speed: 2, style: 0 };
  expect(contact(driver, bus, fleet.size)).toBeDefined();
  expect(contact(driver, { ...bus, style: 0 })).toBeUndefined();
  // a rickshaw beside the lane is clear, where the wider car would touch.
  const rickshaw = { id: of("rickshaw"), x: 1.6, z: -3, dx: 0, dz: -1, speed: 2, style: 0 };
  expect(contact(driver, rickshaw, fleet.size)).toBeUndefined();
  expect(contact(driver, { ...rickshaw })).toBeDefined();
  // the same blow shoves a rickshaw far more than a bus.
  const hit = (car) => {
    transfer(driver, [car], 1 / 60, () => {}, fleet.size);
    return car.speed;
  };
  const light = hit({ id: of("rickshaw"), x: 0, z: -3.2, dx: 0, dz: -1, speed: 2 });
  const heavy = hit({ ...bus, z: -6.2 });
  expect(light).toBeGreaterThan(10);
  expect(heavy).toBeLessThan(4);
});

test("shared traffic draws the dhaka fleet through place.createFleet", async () => {
  const { createTraffic } = await import(join(stage, "traffic.js"));
  const road = { name: "Test Road", one: false, width: 14.4, points: [[0, 600], [0, -600]] };
  const scene = new T.Scene();
  const traffic = createTraffic(scene, { roads: [road] }, [], { sites: [] }, []);
  const pose = { x: 0, z: 0, carX: 0, carZ: 0, carHeading: 0, speed: 0, spectating: true };
  for (let i = 0; i < 30; i++) traffic.update(pose, 0.25, null, 20, [], [], false);
  expect(traffic.count).toBeGreaterThan(4);
  const kinds = new Set(traffic.fleet.map((c) => c.kind));
  expect([...kinds].every((k) => ["rickshaw", "cng", "bus"].includes(k))).toBe(true);
  for (const c of traffic.fleet) if (c.kind === "rickshaw") expect(c.free).toBeLessThan(4.5);
  const root = scene.getObjectByName("traffic");
  const drawn = root.children.filter((m) => m.visible && m.count > 0);
  // bodies are vertex coloured and flat shaded; night lamps and shadows show.
  expect(drawn.some((m) => m.material.vertexColors && m.material.flatShading)).toBe(true);
  expect(drawn.length).toBeGreaterThan(4);
  expect(root.children.length).toBeLessThan(40);
  traffic.dispose();
  expect(scene.getObjectByName("traffic")).toBeUndefined();
});
