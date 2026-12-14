import * as T from "./three.js";
import { busRoutes } from "./bus-routes.js";
import { lineService } from "./line-service.js";
import { Builder, flat, path, place, signTexture, signPlane, release, noise } from "./transit-kit.js";

// buses through the district: the dhaka chaka gulshan circular, the hatirjheel
// circular and three city routes. stops are the bus stops mapped in
// openstreetmap; osm has no route relations here, so each route is a named run
// of real stops along the shortest streets between them (transit/collect.py).
// the timetables are simulated. the buses are original models in route colours.

const KERB = 2.7; // a bus keeps this far left of the street's centreline
const LENGTH = 10.6;
const BUS_OPEN = [6.5 * 3600, 23 * 3600];

export function busLines() {
  return busRoutes.map((r, i) => {
    const route = turning(path(r.path), r.kind === "circular");
    const stops = r.stops.map((stop, k) => ({ ...stop, index: k }));
    const service = lineService({
      length: route.length,
      stops: stops.map((st) => st.s),
      circular: r.kind === "circular",
      cruise: 7,
      accel: 0.9,
      dwell: 18,
      headway: () => r.headway,
      open: BUS_OPEN,
      offset: (r.headway * (0.35 + 0.1 * i)) | 0,
    });
    // a circular route's last stop is its first again.
    const unique = r.kind === "circular" ? stops.slice(0, -1) : stops;
    return { kind: "bus", name: r.name, bn: r.bn, colour: r.colour, circular: r.kind === "circular", route, stops, unique, service };
  });
}

// a route whose heading turns through each corner instead of at its vertex.
// the kerbside point is offset from the centreline square to the heading, and
// a polyline's heading changes all at once at a vertex: the bus leapt sideways
// 3.8 m at a right-angle corner and 5.4 m (twice the kerb offset) at a u-turn,
// and its yaw flipped, in one frame. heading(s) is the route's unwrapped
// direction averaged over TURN metres either side of s, so it turns smoothly
// through every corner and the offset point never runs backwards
// (KERB * pi / (2 * TURN) < 1).
const TURN = 9;
export function turning(route, circular = false) {
  const { points, spans, length } = route;
  const n = points.length - 1;
  const raw = [];
  for (let i = 0; i < n; i++) raw.push(Math.atan2(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]));
  // unwrapped: each segment's angle within a half turn of the one before; a
  // u-turn swings back across the road (a half turn the same way every time).
  const angle = [raw[0]];
  const turnOf = (to, from) => {
    let d = to - from;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    return Math.abs(Math.abs(d) - Math.PI) < 1e-6 ? Math.PI : d;
  };
  for (let i = 1; i < n; i++) angle.push(angle[i - 1] + (spans[i + 1] - spans[i] > 1e-9 ? turnOf(raw[i], angle[i - 1]) : 0));
  // round a circular route, the heading gains a whole number of turns per lap.
  const lap = circular ? angle[n - 1] + turnOf(raw[0], angle[n - 1]) - angle[0] : 0;
  // the heading integrated from the start of the route to u (within one lap).
  const integral = [0];
  for (let i = 0; i < n; i++) integral.push(integral[i] + angle[i] * (spans[i + 1] - spans[i]));
  function within(u) {
    let lo = 0,
      hi = spans.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (spans[m] <= u) lo = m;
      else hi = m;
    }
    return integral[lo] + angle[Math.min(lo, n - 1)] * (u - spans[lo]);
  }
  function integrate(u) {
    if (circular) {
      const k = Math.floor(u / length);
      const r = u - k * length;
      return k * integral[n] + lap * length * ((k * (k - 1)) / 2) + k * lap * r + within(r);
    }
    if (u < 0) return angle[0] * u;
    if (u > length) return integral[n] + angle[n - 1] * (u - length);
    return within(u);
  }
  function heading(s) {
    const a = (integrate(s + TURN) - integrate(s - TURN)) / (2 * TURN);
    return { dx: Math.sin(a), dz: Math.cos(a) };
  }
  return { ...route, heading };
}

// the kerbside point beside a route at s, for a bus going dir: the left of travel.
export function kerbside(route, s, dir, offset = KERB) {
  const p = route.at(s);
  const h = route.heading ? route.heading(s) : p;
  const dx = h.dx * dir,
    dz = h.dz * dir;
  return { x: p.x + dz * offset, z: p.z - dx * offset, dx, dz };
}

// buses on the street. the timetable (line-service.js) says where each bus
// should be; a bus that finds something in its lane ahead holds back instead
// and makes up the time once the lane clears. it keeps a car length to street
// traffic and other buses, at a stop too, and stops well behind the player's
// car, clear of the chase camera. the bus being ridden keeps its timetable.
// no rendering: the same steps with the same street give the same buses.
export const BUS_GAP = 5;
export const PLAYER_GAP = 13;
const CATCH_UP = 9; // m/s at most while making up time
const PULL = 1.2; // m/s² a held bus pulls away at
const BRAKE = 2.5; // m/s² it brakes at for what is ahead or its timetable
const HARD = 4.5; // m/s² at most when something cuts into the gap ahead
const TOUCH = 0.5; // m it never comes closer than, gap or not
const SETTLE = 0.5; // s to fall in with its timetable once close
const HALF_WIDTH = 1.25;

// a vehicle by its line, direction and departure, the same number every frame.
function busKey(line, vehicle) {
  return line.name + "|" + vehicle.dir + "|" + Math.round(vehicle.start);
}

export function busFlow(lines) {
  let held = new Map(); // vehicle key -> { s, v }: where the bus has reached, how fast
  let previous = [];
  // what a bus must keep clear of, as { x, z, dx?, dz?, half, gap }.
  function blockers(player, traffic) {
    const list = [];
    if (player && !player.spectating) {
      if (player.walking) list.push({ x: player.x, z: player.z, half: 0.4, gap: 3 });
      const carX = player.carX ?? player.x,
        carZ = player.carZ ?? player.z;
      list.push({ x: carX, z: carZ, half: 2.3, gap: player.walking ? BUS_GAP : PLAYER_GAP });
    }
    for (const c of traffic) list.push({ x: c.x, z: c.z, dx: c.dx, dz: c.dz, half: c.halfLength ?? 2.3, gap: BUS_GAP });
    for (const b of previous) list.push({ x: b.x, z: b.z, dx: b.dx, dz: b.dz, half: LENGTH / 2, gap: BUS_GAP, key: b.key });
    return list;
  }
  // how far a bus at s may still move ahead before it is too close to one of
  // them (free, keeping each one's gap) and before it would touch one (hard).
  // its lane is the kerb line ahead along its route, sampled every LOOK_STEP
  // metres, so a car round a bend is seen as early as one on a straight.
  const LOOK = 80,
    LOOK_STEP = 4;
  function room(line, s, dir, list, key) {
    const lane = [];
    for (let j = 0; j * LOOK_STEP <= LOOK; j++) lane.push(kerbside(line.route, s + dir * j * LOOK_STEP, dir));
    const k = lane[0];
    let free = Infinity,
      hard = Infinity;
    for (const b of list) {
      if (b.key === key) continue;
      if (Math.abs(b.x - k.x) > LOOK + 10 || Math.abs(b.z - k.z) > LOOK + 10) continue;
      let best = -1,
        near = Infinity;
      for (let j = 0; j < lane.length; j++) {
        const d = (b.x - lane[j].x) ** 2 + (b.z - lane[j].z) ** 2;
        if (d < near) {
          near = d;
          best = j;
        }
      }
      if (near > (LOOK_STEP + HALF_WIDTH + 1.15) ** 2) continue;
      const p = lane[best];
      const u = b.x - p.x,
        v = b.z - p.z;
      // along the lane, or the straight line when that is shorter (round a bend).
      const along = best * LOOK_STEP + u * p.dx + v * p.dz;
      const ahead = Math.min(along, Math.hypot(b.x - k.x, b.z - k.z));
      if (along < 0 || ahead > LOOK) continue;
      if (Math.abs(u * p.dz - v * p.dx) > HALF_WIDTH + 1.15) continue;
      // oncoming traffic passes in the other lane.
      if (b.dx != null && b.dx * p.dx + b.dz * p.dz < -0.3) continue;
      free = Math.min(free, ahead - LENGTH / 2 - b.half - b.gap);
      // one already alongside (routes merging) is braked for, not stopped dead behind.
      if (ahead - LENGTH / 2 - b.half > 0) hard = Math.min(hard, ahead - LENGTH / 2 - b.half - TOUCH);
    }
    return { free, hard };
  }
  // step every running bus to the clock. options: dt, player (the pose: its
  // car, and the walker on foot), traffic (street vehicles), focus (the ride,
  // whose bus keeps its timetable) and closed ({ x, z, radius }: no other bus
  // is shown there).
  function step(clock, { dt = 0, player = null, traffic = [], focus = null, closed = null } = {}) {
    const list = blockers(player, traffic);
    const next = new Map();
    const out = [];
    for (const line of lines) {
      const length = line.route.length;
      for (const vehicle of line.service.running(clock)) {
        const state = line.service.state(vehicle, clock);
        if (!state) continue;
        const key = busKey(line, vehicle);
        const dir = state.dir;
        const mine = !!focus && focus.line === line && focus.vehicle.dir === vehicle.dir && Math.abs(focus.vehicle.start - vehicle.start) < 0.5;
        let s = state.s,
          speed = state.speed;
        if (!mine && held.has(key)) {
          const { s: was, v: wasSpeed } = held.get(key);
          let behind = (state.s - was) * dir;
          // the shorter way round a circular route.
          if (line.circular) behind = ((((behind % length) + length * 1.5) % length) - length / 2);
          const wrap = (v) => (line.circular ? ((v % length) + length) % length : v);
          const { free, hard } = room(line, was, dir, list, key);
          // the speed that brings it back to its timetable's place, braking at
          // BRAKE relative to it: a held bus closes up and falls in with its
          // timetable instead of leaping onto it, and one a little ahead eases.
          // close to it, the correction is in proportion (SETTLE), so it falls in
          // without hunting either side of its place.
          const error = behind - state.speed * dt;
          const track = state.speed + Math.sign(error) * Math.min(Math.sqrt(2 * BRAKE * Math.abs(error)), Math.abs(error) / SETTLE);
          // as fast as it can pull away to, no faster than it can still brake
          // for what is ahead: it slows to a stand and pulls away again
          // instead of stopping dead from cruise.
          const limit = Math.max(
            0,
            Math.min(wasSpeed + PULL * dt, Math.max(state.speed, CATCH_UP), Math.sqrt(2 * BRAKE * Math.max(0, free)), track),
          );
          // something that cuts in close ahead (a bus of another route joining
          // the street, the player pulling in) is braked for as hard as keeping
          // the gap needs, up to HARD; the gap is given up rather than stopping
          // in a frame, and it never comes to touching.
          const need = free > 0 ? (wasSpeed * wasSpeed) / (2 * (free + wasSpeed * dt)) : Infinity;
          const v = Math.max(limit, wasSpeed - HARD * dt);
          const keep = need <= 2 * HARD ? free : Infinity;
          let go = dt > 0 ? Math.max(0, Math.min(hard, keep, v * dt)) : 0;
          // back on its timetable: it keeps it exactly from here.
          if (dt > 0 && limit * dt >= behind - 0.02 * dt && Math.abs(behind - go) < 0.02 * dt && behind <= Math.min(hard, free)) go = behind;
          s = wrap(was + dir * go);
          speed = dt > 0 ? go / dt : wasSpeed;
        }
        next.set(key, { s, v: speed });
        const k = kerbside(line.route, s, dir);
        if (!mine && closed && Math.hypot(k.x - closed.x, k.z - closed.z) < closed.radius) continue;
        out.push({ key, line, vehicle, state, mine, s, dir, speed, x: k.x, z: k.z, dx: k.dx, dz: k.dz });
      }
    }
    held = next;
    previous = out;
    return out;
  }
  // the buses as obstacles for street traffic: deck/traffic-flow.js yields to
  // these the way toronto's traffic yields to streetcars.
  function obstacles(buses) {
    const list = [];
    for (const b of buses)
      for (const o of [-LENGTH / 2 + 1.4, 0, LENGTH / 2 - 1.4]) {
        const k = kerbside(b.line.route, b.s + b.dir * o, b.dir);
        list.push({ x: k.x, z: k.z, dx: k.dx, dz: k.dz, speed: b.speed, radius: 1.4, front: false, doors: 0 });
      }
    return list;
  }
  return { step, obstacles };
}

// where a bus stands for its state ({ s, dir }), with the ground height(x, z).
// it pitches with the ground between its axles, over a raised deck's hump too.
export function busPose(line, state, height = () => 0) {
  const k = kerbside(line.route, state.s, state.dir);
  const axle = LENGTH * 0.3;
  const rise = height(k.x + k.dx * axle, k.z + k.dz * axle) - height(k.x - k.dx * axle, k.z - k.dz * axle);
  return { x: k.x, z: k.z, y: height(k.x, k.z), yaw: Math.atan2(k.dx, k.dz), pitch: -Math.atan2(rise, 2 * axle), dx: k.dx, dz: k.dz };
}

// a single-deck city bus, local +z forward, wheels on y = 0.
function busGeometry(colour) {
  const b = new Builder();
  const L = LENGTH;
  b.box(colour, 2.5, 1.05, L, place(0, 0.38, 0));
  b.box("#f2ecdc", 2.5, 0.22, L, place(0, 1.43, 0));
  b.box("#1b252c", 2.48, 1.0, L - 0.6, place(0, 1.65, -0.1));
  b.box("#f2ecdc", 2.5, 0.42, L, place(0, 2.65, 0));
  b.box(colour, 2.3, 0.18, L - 1.2, place(0, 3.07, 0));
  // windscreen, a destination board frame and bumpers.
  b.box("#22323b", 2.3, 1.25, 0.08, place(0, 1.45, L / 2 + 0.01));
  b.box("#141618", 2.52, 0.3, 0.2, place(0, 0.3, L / 2));
  b.box("#141618", 2.52, 0.3, 0.2, place(0, 0.3, -L / 2));
  b.box("#141618", 2.0, 0.34, 0.06, place(0, 2.72, L / 2 + 0.02));
  // the front door on the left, the rear door behind the second axle.
  for (const d of [L / 2 - 1.3, -1.2]) b.box("#2a3a42", 0.06, 2.15, 1.1, place(1.26, 0.35, d));
  for (const z of [L * 0.31, -L * 0.3])
    for (const side of [-1, 1]) b.cylinder("#121314", 0.48, 0.32, place(side * 1.1, 0.48, z, 0, 0, Math.PI / 2), 12);
  return b.geometry();
}

export function createBusScene(scene, lines, height) {
  const group = new T.Group();
  group.name = "Dhaka buses";
  scene.add(group);
  const material = flat({ roughness: 0.6, metalness: 0.1 });
  const lamps = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const lightGeometry = (() => {
    const b = new Builder();
    for (const side of [-0.95, 0.95]) b.box("#fff3d2", 0.35, 0.16, 0.06, place(side, 0.62, LENGTH / 2 + 0.06));
    for (const side of [-1.0, 1.0]) b.box("#ff2a12", 0.22, 0.3, 0.06, place(side, 0.7, -LENGTH / 2 - 0.06));
    return b.geometry();
  })();
  const kits = new Map();
  for (const line of lines) {
    const destination = signTexture({ en: line.name, bn: line.bn, colour: "#141618", ink: "#ffb238", width: 512, height: 128 });
    kits.set(line, { geometry: busGeometry(line.colour), destination });
  }
  // the stops: a pole with the route colours and the stop's names, a shelter,
  // and passengers who board while a bus stands there.
  const stops = new Map();
  const people = new T.InstancedMesh(new T.BoxGeometry(0.48, 1.6, 0.32), new T.MeshStandardMaterial({ roughness: 0.9 }), 512);
  people.frustumCulled = false;
  people.count = 0;
  group.add(people);
  for (const line of lines)
    for (const stop of line.unique) {
      const key = stop.name + Math.round(stop.at[0]) + Math.round(stop.at[1]);
      if (!stops.has(key)) stops.set(key, { ...stop, lines: [] });
      stops.get(key).lines.push(line);
      stop.shared = stops.get(key);
    }
  for (const stop of stops.values()) {
    const line = stop.lines[0];
    const k = kerbside(line.route, stop.s, 1, KERB + 2.9);
    stop.kerb = k;
    stop.ground = height(k.x, k.z);
    const yaw = Math.atan2(k.dx, k.dz);
    // local +z runs with the buses, +x away from the road.
    const g = new T.Group();
    const b = new Builder();
    b.cylinder("#3c4348", 0.06, 3.0, place(0, 0, 0), 6);
    b.box("#d9d6cc", 1.7, 0.1, 4.0, place(2.4, 2.5, -3));
    for (const o of [-1.8, 1.8]) b.box("#5c6368", 0.08, 2.5, 0.08, place(3.1, 0, -3 + o));
    b.box("#8fa4ad", 0.05, 1.6, 3.8, place(3.15, 0.6, -3));
    b.box("#6d757b", 0.5, 0.45, 3.0, place(2.8, 0, -3));
    stop.lines.forEach((l, i) => b.box(l.colour, 0.04, 0.2, 0.55, place(0.04, 2.25 - i * 0.22, 0)));
    g.add(b.mesh(material));
    const sign = signPlane(signTexture({ en: stop.name, bn: stop.bn || line.bn, colour: line.colour, badge: "B", width: 768, height: 256 }), 1.5, 0.5);
    sign.position.set(0, 2.75, 0);
    sign.rotation.y = -Math.PI / 2;
    g.add(sign);
    g.position.set(k.x, stop.ground, k.z);
    g.rotation.y = yaw;
    group.add(g);
    stop.group = g;
  }

  const pool = [];
  const active = new Map();
  function model(line) {
    const kit = kits.get(line);
    let bus = pool.find((m) => m.line === line && !m.used);
    if (!bus) {
      const g = new T.Group();
      g.add(new T.Mesh(kit.geometry, material), new T.Mesh(lightGeometry, lamps));
      const board = new T.Mesh(new T.PlaneGeometry(1.9, 0.3), new T.MeshBasicMaterial({ map: kit.destination, toneMapped: false }));
      board.position.set(0, 2.89, LENGTH / 2 + 0.06);
      g.add(board);
      bus = { line, group: g, used: false };
      pool.push(bus);
      group.add(g);
    }
    bus.used = true;
    return bus;
  }

  // the bus's pose on the road for its state. it faces the route's smoothed
  // heading: a chord between kerb points ahead and behind folds over itself
  // in a u-turn and flipped the bus round in a frame.
  function pose(line, state) {
    return busPose(line, state, height);
  }

  const m4 = new T.Matrix4();
  const col = new T.Color();
  const shirts = ["#d0463d", "#2f5d8f", "#e3b23c", "#4f8a3b", "#7a4b8f", "#f0ede6", "#24272b", "#c46a2c", "#1f7b77"];
  let lastBoarding = new Map();
  const flow = busFlow(lines);
  let obstacles = [];
  // street: { dt, player, traffic, closed } for busFlow.step.
  function update(eye, clock, flight, lights, focus, street = {}) {
    for (const m of pool) m.used = false;
    const reach = flight ? 0 : 900;
    lamps.color.setScalar(0.15 + 0.85 * lights);
    const standing = new Set();
    const buses = flow.step(clock, { ...street, focus });
    const near = [];
    for (const b of buses) {
      const { line, state, mine } = b;
      const p = pose(line, b);
      if (!mine && Math.hypot(p.x - eye.x, p.z - eye.z) > reach) continue;
      near.push(b);
      const bus = model(line);
      bus.group.position.set(p.x, p.y, p.z);
      bus.group.rotation.set(p.pitch, p.yaw, 0, "YXZ");
      // passengers board only while the bus is really at its stop.
      if (state.stop >= 0 && Math.abs(b.s - state.s) < 1) standing.add(line.stops[state.stop].shared ?? line.stops[state.stop]);
    }
    obstacles = flight ? [] : flow.obstacles(near);
    for (const m of pool) m.group.visible = m.used;
    // waiting passengers: they gather between buses and board when one stands.
    let n = 0;
    for (const stop of stops.values()) {
      if (Math.hypot(stop.kerb.x - eye.x, stop.kerb.z - eye.z) > 500) continue;
      const phase = (clock / 40 + noise(stop.index ?? 0, 9) * 9) % 6;
      let count = 2 + Math.floor(phase);
      if (standing.has(stop)) {
        const since = lastBoarding.get(stop) ?? clock;
        lastBoarding.set(stop, since);
        count = Math.max(0, count - Math.floor((clock - since) / 2.5));
      } else lastBoarding.delete(stop);
      for (let i = 0; i < count && n < people.instanceMatrix.count; i++) {
        const k = i + 31 * Math.round(stop.at[0]);
        const along = -3 + (noise(k, 1) - 0.5) * 5,
          back = 0.8 + noise(k, 2) * 1.6;
        const { dx, dz } = stop.kerb;
        const x = stop.kerb.x + dx * along + dz * back,
          z = stop.kerb.z + dz * along - dx * back;
        m4.makeTranslation(x, stop.ground + 0.8, z);
        people.setMatrixAt(n, m4);
        people.setColorAt(n++, col.set(shirts[Math.floor(noise(k, 3) * shirts.length)]));
      }
    }
    people.count = n;
    people.instanceMatrix.needsUpdate = true;
    if (people.instanceColor) people.instanceColor.needsUpdate = true;
    group.visible = !flight;
    return pool.some((m) => m.used);
  }

  return {
    group,
    stops,
    pose,
    update,
    // the shown buses, for street traffic to yield to.
    get obstacles() {
      return obstacles;
    },
    dispose() {
      release(group);
      for (const kit of kits.values()) {
        kit.geometry.dispose();
        kit.destination.dispose();
      }
      lightGeometry.dispose();
      material.dispose();
      lamps.dispose();
    },
  };
}

export { LENGTH as BUS_LENGTH };
