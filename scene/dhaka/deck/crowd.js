// dhaka's street crowd. thousands of footpath walkers, people waiting at bus
// stops and tea stalls, crowds at the circles, markets and mosques, and people
// crossing mid-block between the vehicles. it sits beside the shared walkers
// in pedestrians.js, which keep their own detailed figures and car impacts.
//
// walkers are stateless: each one's place is a function of its seed and the
// ambient clock, so a block left and found again looks the same. only the
// crossers keep state, because they wait for a gap in the traffic.
import * as T from "./three.js";
import { canvasMap } from "./surfaces.js";
import { surfaceHeight } from "./spatial.js";
import { monsoon } from "./monsoon.js";
import { density, MAX } from "./density.js";
import { roadClass, street } from "./street.js";
import { hash } from "./fleet.js";
import {
  OUTFIT_NAMES,
  STRIDE,
  UMBRELLAS,
  clothe,
  crowdBatch,
  crowdMaterial,
  outfitFor,
  placeInstance,
  umbrella,
} from "./people.js";
import { createStreetLife, stallSites } from "./street-life.js";

// send only the instances in use to the gpu, not the whole capacity.
function upload(attribute, count) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const square = (a, b) => a * a + b * b;

// ----------------------------------------------------- where people gather

// in game metres, south and west of gulshan 1 circle. the named places are the
// survey's points of interest (scene/dhaka/dhaka.json, with z negated) and the
// circles from courses.js.
export const HOTSPOTS = [
  { name: "Gulshan 1", kind: "circle", at: [5.22, -10.19], radius: 150, boost: 2.8 },
  { name: "Gulshan 2 Circle", kind: "circle", at: [-1571.51, 261.13], radius: 140, boost: 2.5 },
  { name: "Banani", kind: "market", at: [-1080.0, 927.71], radius: 160, boost: 2.3 },
  { name: "Mohakhali", kind: "market", at: [125.75, 1240.04], radius: 180, boost: 2.7 },
  { name: "Notun Bazar", kind: "market", at: [-1965.85, -730.71], radius: 150, boost: 2.5 },
  { name: "Badda", kind: "market", at: [-401.73, -1396.55], radius: 150, boost: 2.3 },
  { name: "Middle Badda", kind: "market", at: [-21.76, -964.62], radius: 130, boost: 2.1 },
  { name: "Merul Badda", kind: "market", at: [931.97, -945.38], radius: 130, boost: 2.1 },
  { name: "Shahjadpur", kind: "market", at: [-1256.96, -762.26], radius: 130, boost: 2.1 },
  { name: "Korail", kind: "market", at: [-628.86, 786.1], radius: 170, boost: 2.5 },
  { name: "Central Mosque Grounds", kind: "mosque", at: [-1047.9, 201.5], radius: 90, boost: 2.1 },
  { name: "Azad Mosque", kind: "mosque", at: [-1082.66, 231.76], radius: 70, boost: 1.9 },
];

// how much busier a footpath is near a hotspot, and which kind it is near.
export function hotspotAt(x, z, spots = HOTSPOTS) {
  let boost = 1,
    kind = "";
  for (const s of spots) {
    const d2 = square(x - s.at[0], z - s.at[1]);
    if (d2 >= s.radius * s.radius) continue;
    const b = 1 + (s.boost - 1) * (1 - d2 / (s.radius * s.radius));
    if (b > boost) {
      boost = b;
      kind = s.kind;
    }
  }
  return { boost, kind };
}

// ------------------------------------------------------------ footpaths

// the left of travel is (dz, -dx) when x points south and z west.
const left = (dx, dz) => [dz, -dx];
const skipRoad = (road) => !road.width || road.width < 3.8 || /ramp|flyover|bridge/i.test(road.name ?? "");

// a polyline moved sideways by a distance, with mitred corners.
function offsetLine(points, distance) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const [ax, az] = points[Math.max(0, i - 1)],
      [bx, bz] = points[Math.min(points.length - 1, i + 1)];
    const d = Math.hypot(bx - ax, bz - az) || 1;
    const [nx, nz] = left((bx - ax) / d, (bz - az) / d);
    out.push([points[i][0] + nx * distance, points[i][1] + nz * distance]);
  }
  return out;
}

// carriageways as segments in a grid, to ask whether a point is on a road.
export function carriageways(roads, cell = 32) {
  const cells = new Map();
  for (const road of roads) {
    if (!road.width) continue;
    const half = road.width / 2;
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = road.points[i - 1],
        [bx, bz] = road.points[i];
      const seg = { ax, az, bx, bz, half, road };
      for (let a = Math.floor((Math.min(ax, bx) - half) / cell); a <= Math.floor((Math.max(ax, bx) + half) / cell); a++)
        for (let b = Math.floor((Math.min(az, bz) - half) / cell); b <= Math.floor((Math.max(az, bz) + half) / cell); b++) {
          const k = a * 4096 + b;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(seg);
        }
    }
  }
  // the road whose carriageway, widened by margin, holds the point.
  return (x, z, margin = 0) => {
    for (const s of cells.get(Math.floor(x / cell) * 4096 + Math.floor(z / cell)) ?? []) {
      const ux = s.bx - s.ax,
        uz = s.bz - s.az;
      const t = clamp(((x - s.ax) * ux + (z - s.az) * uz) / (ux * ux + uz * uz || 1), 0, 1);
      if (square(x - s.ax - ux * t, z - s.az - uz * t) < (s.half + margin) ** 2) return s.road;
    }
    return null;
  };
}

// footpaths beside the surveyed roads: both sides of a two-way road, the
// outer kerb of a one-way carriageway (its median side has no footpath).
// they break where they would cross another carriageway, at the junctions.
export function sidewalks(roads, step = 2) {
  const onRoad = carriageways(roads);
  const walks = [];
  for (const road of roads) {
    if (skipRoad(road) || road.points.length < 2) continue;
    const reach = road.width / 2 + 1.3;
    for (const side of road.one ? [1] : [1, -1]) {
      const line = offsetLine(road.points, side * reach);
      let run = [],
        pending = null;
      // keep the corners and the last open sample before each break.
      const flush = () => {
        if (pending) run.push(pending);
        pending = null;
        if (run.length > 1) {
          run.road = road;
          run.side = side;
          walks.push(run);
        }
        run = [];
      };
      for (let i = 1; i < line.length; i++) {
        const [ax, az] = line[i - 1],
          [bx, bz] = line[i];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
        for (let k = i === 1 ? 0 : 1; k <= n; k++) {
          const p = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
          if (onRoad(p[0], p[1], 0.5)) flush();
          else if (!run.length || k === n) {
            run.push(p);
            pending = null;
          } else pending = p;
        }
      }
      flush();
    }
  }
  return walks;
}

// split footpaths into sections of up to sixty metres, each with a stable id.
export function sections(walks, most = 60) {
  const out = [];
  for (const walk of walks) {
    let run = [walk[0]],
      length = 0;
    const spans = [0];
    const close = () => {
      if (run.length > 1 && length > 4) {
        const mid = sample({ points: run, spans: spans.slice(), length }, length / 2);
        out.push({ id: out.length, points: run, spans: spans.slice(), length, x: mid[0], z: mid[1], road: walk.road });
      }
    };
    for (let i = 1; i < walk.length; i++) {
      let [ax, az] = run[run.length - 1];
      const [bx, bz] = walk[i];
      let d = Math.hypot(bx - ax, bz - az);
      while (length + d > most) {
        const t = (most - length) / d;
        const cut = [ax + (bx - ax) * t, az + (bz - az) * t];
        run.push(cut);
        spans.push(most);
        length = most;
        close();
        run = [cut];
        spans.length = 1;
        length = 0;
        [ax, az] = cut;
        d = Math.hypot(bx - ax, bz - az);
      }
      run.push([bx, bz]);
      length += d;
      spans.push(length);
    }
    close();
  }
  return out;
}

// a point and heading at a distance along a section.
export function sample(section, s) {
  const { points, spans } = section;
  let i = 1;
  while (i < spans.length - 1 && spans[i] < s) i++;
  const [ax, az] = points[i - 1],
    [bx, bz] = points[i];
  const d = spans[i] - spans[i - 1] || 1;
  const t = clamp((s - spans[i - 1]) / d, 0, 1);
  return [ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / d, (bz - az) / d];
}

// ----------------------------------------------------- bus stops and crossings

// stops along the main roads every few hundred metres, on the left kerb of
// each direction of travel. x, z is where a bus pulls in; wx, wz where people
// wait on the footpath; dx, dz the direction of travel.
export function busStops(roads, every = 360) {
  const stops = [];
  for (const road of roads) {
    if (skipRoad(road) || roadClass(road.width, road.one) !== "main") continue;
    for (const dir of road.one ? [1] : [1, -1]) {
      const points = dir > 0 ? road.points : [...road.points].reverse();
      let next = every * (0.35 + 0.5 * hash(Math.round(points[0][0] * 7 + points[0][1] * 13), 5)),
        walked = 0;
      for (let i = 1; i < points.length; i++) {
        const [ax, az] = points[i - 1],
          [bx, bz] = points[i];
        const d = Math.hypot(bx - ax, bz - az);
        if (d < 0.01) continue;
        const dx = (bx - ax) / d,
          dz = (bz - az) / d;
        const [nx, nz] = left(dx, dz);
        while (next < walked + d) {
          const t = next - walked;
          if (t > 12 && d - t > 12) {
            const x = ax + dx * t,
              z = az + dz * t;
            const kerb = road.width / 2 - 1.2,
              path = road.width / 2 + 1.5;
            stops.push({ x: x + nx * kerb, z: z + nz * kerb, wx: x + nx * path, wz: z + nz * path, dx, dz, road: road.name });
          }
          next += every;
        }
        walked += d;
      }
    }
  }
  return stops;
}

// mid-block crossing places: the middle of each long block on two-way and
// one-way roads, well clear of the junctions at its ends.
export function crossingSlots(roads) {
  const slots = [];
  for (const road of roads) {
    if (skipRoad(road) || road.width < 5.5 || road.width > 17) continue;
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = road.points[i - 1],
        [bx, bz] = road.points[i];
      const d = Math.hypot(bx - ax, bz - az);
      if (d < 38) continue;
      const n = Math.max(1, Math.floor((d - 32) / 70));
      for (let k = 0; k < n; k++) {
        const t = 16 + ((d - 32) * (k + 0.5)) / n;
        slots.push({
          id: slots.length,
          x: ax + ((bx - ax) * t) / d,
          z: az + ((bz - az) * t) / d,
          dx: (bx - ax) / d,
          dz: (bz - az) / d,
          width: road.width,
          room: Math.min(t, d - t) - 6,
        });
      }
    }
  }
  return slots;
}

// a spatial index of anything with x and z, by square cells.
function grid(items, cell) {
  const cells = new Map();
  for (const item of items) {
    const k = Math.floor(item.x / cell) * 4096 + Math.floor(item.z / cell);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(item);
  }
  return (x, z, radius, out = []) => {
    out.length = 0;
    const r = Math.ceil(radius / cell);
    const u = Math.floor(x / cell),
      v = Math.floor(z / cell);
    for (let a = u - r; a <= u + r; a++)
      for (let b = v - r; b <= v + r; b++) {
        const list = cells.get(a * 4096 + b);
        if (list) for (const item of list) out.push(item);
      }
    return out;
  };
}

// ------------------------------------------------------------ the crowd

// people along a footpath at most this dense, before the setting thins them.
const PER_METRE = 0.3;
const crossing = { crossing: true };

// is a mid-block crossing clear of the street vehicles at this point along
// the road? a stopped vehicle on the line blocks it; a moving one blocks it
// when it could not stop before the line.
export function crossingClear(slot, along, vehicles, driver) {
  const cx = slot.x + slot.dx * along,
    cz = slot.z + slot.dz * along;
  const reach = slot.width / 2 + 1;
  function blocked(x, z, dx, dz, speed, halfLength, halfWidth) {
    const u = (x - cx) * slot.dx + (z - cz) * slot.dz,
      v = (x - cx) * slot.dz - (z - cz) * slot.dx;
    if (Math.abs(v) > reach + halfWidth) return false;
    if (Math.abs(u) < halfLength + 0.9) return true;
    if (speed < 0.5) return false;
    const heading = Math.sign(dx * slot.dx + dz * slot.dz);
    const gap = -u * heading - halfLength;
    return gap > 0 && gap < 3 + speed * 2.4;
  }
  for (const c of vehicles) {
    if (square(c.x - cx, c.z - cz) > 50 * 50) continue;
    if (blocked(c.x, c.z, c.dx, c.dz, c.speed ?? 0, c.halfLength ?? 2.3, c.halfWidth ?? 1)) return false;
  }
  if (driver) {
    const dx = Math.sin(driver.carHeading),
      dz = -Math.cos(driver.carHeading);
    if (blocked(driver.carX, driver.carZ, dx, dz, Math.abs(driver.speed ?? 0), 2.4, 1.05)) return false;
  }
  return true;
}

// the crowd simulation, free of three.js so tests can run it headless.
export function crowdSim({ roads = [], walks, spots = HOTSPOTS, stops = [], stalls = [], ground } = {}) {
  const all = sections(walks ?? sidewalks(roads));
  const nearSections = grid(all, 64);
  const slots = crossingSlots(roads);
  const nearSlots = grid(slots, 64);
  const nearStops = grid(stops, 64);
  const nearStalls = grid(stalls, 64);
  const height = ground ?? (() => 0.147);
  const found = [];
  // each section's candidates are seeded once, on first sight.
  const seeded = new Map();
  function seed(section) {
    let list = seeded.get(section.id);
    if (list) return list;
    const { boost, kind } = hotspotAt(section.x, section.z, spots);
    const n = Math.ceil(section.length * PER_METRE * boost);
    list = [];
    for (let i = 0; i < n; i++) {
      const id = section.id * 4093 + i;
      const s0 = hash(id, 11) * section.length;
      const [x, z] = sample(section, s0);
      list.push({
        id,
        rank: hash(id, 13),
        idle: hash(id, 15) < (kind ? 0.42 : 0.24),
        speed: 1.05 + 0.5 * hash(id, 17),
        s0,
        lane: (hash(id, 19) - 0.5) * 1.3,
        near: kind,
        y: Math.max(0.02, height(x, z)),
        scale: 0.93 + 0.12 * hash(id, 21),
        yaw: hash(id, 25) * TAU,
      });
    }
    seeded.set(section.id, list);
    return list;
  }
  const people = [],
    crossers = [],
    waiting = new Map();
  let candidates = 0;

  // a person on the move or at rest along a footpath.
  function walker(section, p, clock) {
    let s = p.s0,
      dir = 1;
    if (!p.idle) {
      // back and forth along the section, a long walk each way.
      const L = section.length,
        travel = (p.s0 + p.speed * clock) % (2 * L);
      dir = travel < L ? 1 : -1;
      s = travel < L ? travel : 2 * L - travel;
    }
    const [x, z, dx, dz] = sample(section, s);
    return {
      id: p.id,
      x: x + dz * p.lane,
      z: z - dx * p.lane,
      y: p.y,
      yaw: p.idle ? p.yaw : Math.atan2(dx * dir, dz * dir),
      moving: !p.idle,
      speed: p.idle ? 0 : p.speed,
      scale: p.scale,
      near: p.near,
    };
  }

  // a knot of people around a point, facing it or the road.
  function cluster(id, x, z, n, facing, spread, near) {
    for (let i = 0; i < n; i++) {
      const a = hash(id, 100 + i) * TAU,
        r = spread * (0.45 + 0.55 * hash(id, 200 + i));
      const px = x + Math.cos(a) * r,
        pz = z + Math.sin(a) * r * 0.6;
      people.push({
        id: id * 64 + i,
        x: px,
        z: pz,
        y: Math.max(0.02, height(px, pz)),
        yaw: facing ?? Math.atan2(x - px, z - pz),
        moving: false,
        speed: 0,
        scale: 0.93 + 0.12 * hash(id, 300 + i),
        near,
      });
    }
  }

  function update(focus, dt, { clock = 0, hour = 15, budget, walking = 1, wet = 0, vehicles = [], driver = null } = {}) {
    people.length = 0;
    crossers.length = 0;
    const radius = budget.radius;
    const want = budget.people * clamp(walking, 0.15, 1) * (1 - 0.55 * wet);
    // count the candidates near the focus, then keep the best-ranked share.
    const near = nearSections(focus.x, focus.z, radius, found).filter(
      (s) => square(s.x - focus.x, s.z - focus.z) < radius * radius,
    );
    candidates = 0;
    for (const s of near) candidates += seed(s).length;
    // groups at stops and stalls take part of the budget first.
    const groups = Math.round(want * 0.22);
    const share = clamp((want - groups) / Math.max(1, candidates), 0, 1);
    for (const s of near) for (const p of seed(s)) if (p.rank < share) people.push(walker(s, p, clock));
    let left = groups;
    const busy = clamp(walking, 0.2, 1) * (1 - 0.5 * wet);
    for (const stop of nearStops(focus.x, focus.z, radius, [])) {
      if (left <= 0) break;
      const n = Math.min(left, Math.round((3 + 9 * hash(Math.round(stop.wx * 3), 7)) * busy));
      cluster(Math.round(stop.wx * 31 + stop.wz * 17), stop.wx, stop.wz, n, Math.atan2(-stop.dz, stop.dx), 1.6, "stop");
      left -= n;
    }
    for (const stall of nearStalls(focus.x, focus.z, radius, [])) {
      if (left <= 0) break;
      if (stall.kind === "rank") continue;
      const n = Math.min(left, Math.round((2 + 5 * hash(stall.id, 7)) * busy));
      // customers stand on the footpath in front of the counter and its bench.
      cluster(stall.id + 7919, stall.x + stall.nx * 1.75, stall.z + stall.nz * 1.75, n, null, 0.6, "stall");
      left -= n;
    }
    // mid-block crossers, a handful of slots near the focus at a time.
    const slotsNear = nearSlots(focus.x, focus.z, Math.min(radius, 90), []);
    const active = new Set();
    for (const slot of slotsNear) {
      if (square(slot.x - focus.x, slot.z - focus.z) > 90 * 90) continue;
      active.add(slot.id);
      cross(slot, dt, clock, busy * hotspotAt(slot.x, slot.z, spots).boost, vehicles, driver);
    }
    for (const id of waiting.keys()) if (!active.has(id)) waiting.delete(id);
    return { people, crossers };
  }

  // a crossing slot cycles: quiet, a group waits at the kerb, then crosses
  // where there is a gap, weaving between stopped vehicles in a jam.
  function cross(slot, dt, clock, busy, vehicles, driver) {
    let state = waiting.get(slot.id);
    if (!state) {
      state = { phase: "quiet", until: clock + 4 + 30 * hash(slot.id, Math.floor(clock / 60)) };
      waiting.set(slot.id, state);
    }
    if (state.phase === "quiet") {
      if (clock < state.until) return;
      const n = 1 + Math.floor(hash(slot.id, Math.floor(clock)) * 3);
      state.phase = "wait";
      state.side = hash(slot.id, Math.floor(clock) + 1) < 0.5 ? 1 : -1;
      state.n = n;
      state.since = clock;
      state.along = 0;
      state.at = 0;
      state.seed = Math.floor(clock * 7) + slot.id * 131;
    }
    const kerb = slot.width / 2 + 0.6;
    if (state.phase === "wait") {
      // look for a gap here or a few metres either way along the kerb.
      for (const along of [0, 3, -3, 6, -6, 9, -9]) {
        if (Math.abs(along) > slot.room) continue;
        if (crossingClear(slot, along, vehicles, driver)) {
          state.phase = "cross";
          state.along = along;
          break;
        }
      }
      if (state.phase === "wait" && clock - state.since > 40) return rest(state, clock, busy, slot);
    }
    if (state.phase === "cross") {
      // keep walking unless a vehicle has stopped right across the path.
      const v = -state.side * (state.at - kerb);
      const ahead = { ...slot, width: 1.6, x: slot.x + slot.dz * v, z: slot.z - slot.dx * v };
      const stuck = vehicles.some((c) => {
        const u = (c.x - ahead.x) * slot.dx + (c.z - ahead.z) * slot.dz,
          w = (c.x - ahead.x) * slot.dz - (c.z - ahead.z) * slot.dx;
        return Math.abs(u - state.along) < (c.halfLength ?? 2.3) + 0.5 && Math.abs(w + state.side * 0.9) < (c.halfWidth ?? 1) + 0.5;
      });
      if (!stuck) state.at += dt * 1.35;
      if (state.at > 2 * kerb) return rest(state, clock, busy, slot);
    }
    const across = state.phase === "cross" ? state.at - kerb : -kerb - 0.4;
    for (let i = 0; i < state.n; i++) {
      const lag = i * 0.7,
        v = -state.side * (state.phase === "cross" ? Math.max(-kerb, across - lag) : across - lag * 0.3);
      const a = state.along + (i - (state.n - 1) / 2) * 0.75;
      const x = slot.x + slot.dx * a + slot.dz * v,
        z = slot.z + slot.dz * a - slot.dx * v;
      const onRoad = Math.abs(v) < slot.width / 2;
      const yaw = Math.atan2(-slot.dz * state.side, slot.dx * state.side);
      crossers.push({
        id: state.seed * 8 + i,
        x,
        z,
        y: onRoad ? 0.022 : Math.max(0.022, height(x, z)),
        yaw,
        moving: state.phase === "cross",
        speed: state.phase === "cross" ? 1.35 : 0,
        scale: 0.93 + 0.12 * hash(state.seed, i),
        near: "",
        // traffic yields to people on the carriageway, not those at the kerb.
        path: onRoad ? crossing : undefined,
      });
    }
  }
  function rest(state, clock, busy, slot) {
    state.phase = "quiet";
    state.until = clock + (14 + 40 * hash(slot.id, Math.floor(clock))) / clamp(busy, 0.25, 3);
  }

  return {
    update,
    sections: all,
    slots,
    get candidates() {
      return candidates;
    },
    reset() {
      waiting.clear();
    },
  };
}

// people in the path of the player's moving car step out of its way. the
// crowd has no impacts of its own: the shared walkers keep those.
export function dodge(people, driver) {
  const speed = Math.abs(driver.speed ?? 0);
  if (speed < 1.5) return;
  const hx = Math.sin(driver.carHeading) * Math.sign(driver.speed),
    hz = -Math.cos(driver.carHeading) * Math.sign(driver.speed);
  const reach = 3 + speed * 0.8;
  for (const p of people) {
    const u = p.x - driver.carX,
      v = p.z - driver.carZ;
    const ahead = u * hx + v * hz;
    if (ahead < -2.6 || ahead > reach) continue;
    const side = u * hz - v * hx;
    if (Math.abs(side) > 2.2) continue;
    const push = (2.2 - Math.abs(side)) * (side < 0 ? -1 : 1);
    p.x += hz * push;
    p.z -= hx * push;
    p.yaw = Math.atan2(hz * Math.sign(push), -hx * Math.sign(push));
  }
}

// ------------------------------------------------------------ rendering

// the dhaka crowd beside the shared walkers. location.js passes it the
// walkers city.js made; it returns the same interface, so transit.js and
// traffic.js see crossers among the people they yield to.
export function createCrowd(inner, { scene, district, footways, activity, view }) {
  const roads = district?.roads ?? [];
  const ground = surfaceHeight(scene);
  const onPath = scene.getObjectByName?.("path") ? (x, z) => ground(x, z) > 0.05 : () => true;
  // prefer the surveyed footways the city build made; else beside the roads.
  const walks = footways?.walks?.length ? footways.walks : sidewalks(roads).filter((w) => onPath(...w[Math.floor(w.length / 2)]));
  const stops = busStops(roads);
  street.stops = stops;
  const stalls = stallSites(roads, { stops, buildings: district?.buildings });
  const sim = crowdSim({ roads, walks, stops, stalls, ground: (x, z) => Math.max(0.022, ground(x, z)) });
  const life = createStreetLife(scene, stalls);

  const group = new T.Object3D();
  group.name = "dhaka-crowd";
  const material = crowdMaterial();
  const batches = Object.fromEntries(OUTFIT_NAMES.map((name) => [name, crowdBatch(name, material, MAX.people)]));
  for (const mesh of Object.values(batches)) group.add(mesh);
  const umbrellas = new T.InstancedMesh(umbrella(), new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.7 }), MAX.people);
  umbrellas.name = "crowd-umbrellas";
  umbrellas.count = 0;
  umbrellas.frustumCulled = false;
  group.add(umbrellas);
  const blob = canvasMap(64, 64, (ctx) => {
    const fall = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    fall.addColorStop(0, "#000a");
    fall.addColorStop(0.5, "#0005");
    fall.addColorStop(1, "#0000");
    ctx.fillStyle = fall;
    ctx.fillRect(0, 0, 64, 64);
  });
  const shadows = new T.InstancedMesh(
    new T.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }),
    MAX.people,
  );
  shadows.name = "crowd-shadows";
  shadows.count = 0;
  shadows.frustumCulled = false;
  group.add(shadows);
  scene.add(group);

  const matrix = new T.Matrix4(),
    spot = new T.Matrix4();
  let clock = 0,
    count = 0;
  const combined = [];
  let drawn = [];
  // outfits and colours by person, so a walker keeps its clothes.
  const wardrobe = new Map();
  function dress(p) {
    let w = wardrobe.get(p.id);
    if (!w) {
      if (wardrobe.size > 6000) wardrobe.clear();
      const outfit = outfitFor(p.id, street.hour, p.near);
      w = { outfit, colours: clothe(outfit, p.id) };
      wardrobe.set(p.id, w);
    }
    return w;
  }

  function draw(list, focus, budget) {
    for (const mesh of Object.values(batches)) mesh.count = 0;
    umbrellas.count = shadows.count = 0;
    // nearest first, so a dense block keeps the people beside the player.
    for (const p of list) p.d2 = square(p.x - focus.x, p.z - focus.z);
    list.sort((a, b) => a.d2 - b.d2);
    const n = Math.min(list.length, budget.people);
    const rain = street.rain || (monsoon.on && monsoon.level > 0.05);
    for (let i = 0; i < n; i++) {
      const p = list[i];
      const { outfit, colours } = dress(p);
      const mesh = batches[outfit];
      const scale = p.scale * (outfit === "school" ? 0.74 : 1);
      const far = p.d2 > (budget.radius * 0.7) ** 2;
      const rate = p.moving ? (p.speed * TAU) / 1.45 / scale : 0;
      placeInstance(mesh, mesh.count++, p.x, p.y, p.z, p.yaw, scale, colours, hash(p.id, 3) * TAU, far ? 0 : rate, p.moving ? STRIDE[outfit] : 0);
      if (rain && hash(p.id, 51) < 0.72) {
        matrix.makeRotationY(p.yaw).scale({ x: scale, y: scale, z: scale }).setPosition(p.x + Math.cos(p.yaw) * 0.12 * scale, p.y, p.z - Math.sin(p.yaw) * 0.12 * scale);
        umbrellas.setMatrixAt(umbrellas.count, matrix);
        umbrellas.setColorAt(umbrellas.count++, UMBRELLAS[Math.floor(hash(p.id, 53) * UMBRELLAS.length)]);
      }
      if (!far) {
        spot.makeTranslation(p.x, p.y + 0.012, p.z);
        shadows.setMatrixAt(shadows.count++, spot);
      }
    }
    for (const mesh of [...Object.values(batches), umbrellas, shadows]) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      // only the instances drawn this frame go to the gpu.
      upload(mesh.instanceMatrix, mesh.count);
      if (mesh.instanceColor) upload(mesh.instanceColor, mesh.count);
      for (const name of ["aSkin", "aTop", "aBottom", "aAccent", "aWalk"]) {
        const a = mesh.geometry.attributes[name];
        if (a) upload(a, mesh.count);
      }
    }
    return n;
  }

  function update(pose, dt, flight, hour, closedRoad) {
    const moving = inner.update(pose, dt, flight, hour, closedRoad);
    clock += dt;
    street.hour = hour;
    material.userData.time.value = clock;
    const focus = flight || pose;
    const hidden = closedRoad || (flight && flight.y > 85) || pose.room;
    const budget = density.budget;
    street.rain = view?.dataset.weather === "rain" || monsoon.on;
    const wet = street.rain ? (monsoon.on ? 0.35 + 0.65 * monsoon.level : 0.35) : 0;
    const driver = flight || pose.walking || pose.spectating || pose.replay ? null : pose;
    const { people, crossers } = hidden
      ? { people: [], crossers: [] }
      : sim.update(focus, dt, {
          clock,
          hour,
          budget,
          walking: activity?.(hour)?.walking ?? 1,
          wet,
          vehicles: street.vehicles,
          driver,
        });
    street.crossers = crossers;
    if (driver) dodge(people, driver);
    if (driver) dodge(crossers, driver);
    life.update(focus, budget, hidden, wet);
    drawn = people.concat(crossers);
    count = draw(drawn, focus, budget);
    return moving || count > 0;
  }
  function dispose() {
    inner.dispose();
    life.dispose();
    scene.remove(group);
    for (const mesh of [...Object.values(batches), umbrellas, shadows]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    material.dispose();
    umbrellas.material.dispose();
    shadows.material.dispose();
    blob.dispose();
  }
  return {
    update,
    dispose,
    reset() {
      inner.reset?.();
      sim.reset();
    },
    // traffic yields to the shared walkers and to people on the carriageway.
    get people() {
      const own = inner.people;
      if (!street.crossers.length) return own;
      combined.length = 0;
      for (const p of own) combined.push(p);
      for (const p of street.crossers) combined.push(p);
      return combined;
    },
    get count() {
      return inner.count + count;
    },
    get crowd() {
      return drawn;
    },
  };
}
