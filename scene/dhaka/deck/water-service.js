// dhaka's boats on the water: the hatirjheel water taxi and the buriganga
// launches and crossings. lines come from openstreetmap (water-routes.js) in
// local metres, x south and z west. this module has no rendering and no clock
// of its own: every boat advances only by the dt it is given, so the same
// steps give the same fleet.

export const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

// the water surface the boats sit on: a tenth of a metre over the regional
// terrain (-0.22), enough to win the depth test at a grazing angle, still under
// the streets at grade.
export const WATER = -0.12;

// vessel classes. lengths, beams and heights (to the masthead light) in metres;
// speeds in m/s; dwell in seconds at a jetty. keep is the lateral offset from
// the mapped fairway: boats pass port to port, each keeping to its starboard
// side (inland rules of the road, unlike dhaka's left-hand streets).
export const KINDS = {
  taxi: { length: 12.6, beam: 3.2, height: 3.3, cruise: 6.2, accel: 0.55, brake: 0.8, dwell: 16, keep: 4.5, spacing: 1300 },
  launch: { length: 34, beam: 7.6, height: 13, cruise: 3.6, accel: 0.18, brake: 0.3, dwell: 28, keep: 12, spacing: 1200 },
  crossing: { length: 8.4, beam: 2.2, height: 1.9, cruise: 1.9, accel: 0.35, brake: 0.45, dwell: 12, keep: 0, spacing: 260 },
};

// a boat slows to this under any bridge and stays this far below its soffit.
const BRIDGE_SPEED = 4;
const HEADROOM = 0.35;

export function measure(points) {
  const spans = [0];
  for (let i = 1; i < points.length; i++)
    spans.push(spans[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return spans;
}

// a polyline sampled by distance: position and unit direction.
export function tracer(points) {
  const spans = measure(points);
  const length = spans.at(-1);
  function sample(s) {
    s = clamp(s, 0, length);
    let lo = 0,
      hi = spans.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (spans[m] < s) lo = m;
      else hi = m;
    }
    const [x, z] = points[lo],
      [u, v] = points[hi];
    const w = spans[hi] - spans[lo] || 1;
    const dx = (u - x) / w,
      dz = (v - z) / w,
      t = s - spans[lo];
    return { x: x + dx * t, z: z + dz * t, dx, dz };
  }
  return { spans, length, sample };
}

// where a line passes under bridges: soffit(x, z) gives a deck's underside
// above grade or null. returns the spans [from, to] (metres along the line,
// grown by half the boat) with the lowest soffit over each.
export function crossings(points, sites, soffit, kind) {
  const { length, sample } = tracer(points);
  const half = KINDS[kind].length / 2 + 2;
  const found = [];
  for (const site of sites) {
    let run = null;
    for (let s = 0; s <= length; s += 1) {
      const p = sample(s);
      const h = soffit(site, p.x, p.z);
      if (h === null) {
        if (run) found.push(run);
        run = null;
        continue;
      }
      if (!run) run = { site: site.id, name: site.name, kind: site.kind, from: s, to: s, soffit: h };
      run.to = s;
      run.soffit = Math.min(run.soffit, h);
    }
    if (run) found.push(run);
  }
  for (const c of found) {
    c.from = Math.max(0, c.from - half);
    c.to = Math.min(length, c.to + half);
  }
  return found.sort((a, b) => a.from - b.from);
}

// a service line: the mapped fairway, its stops at jetties and its bridges.
export function waterLine(spec, jetties, bridges = []) {
  const trace = tracer(spec.points);
  const kind = KINDS[spec.kind];
  const stops = (spec.stops ?? []).map(([s, id]) => ({ s: clamp(s, 0, trace.length), jetty: jetties.find((j) => j.id === id) }));
  // how far a boat must sink below the surface to pass each bridge: none for
  // the humped footbridges, the full height of the boat for the at-grade road
  // decks (see water.md). the drop eases in over a boat length.
  const ease = kind.length * 0.5;
  function dip(s) {
    let drop = 0;
    for (const b of bridges) {
      const need = Math.max(0, WATER + kind.height + HEADROOM - b.soffit);
      if (!need) continue;
      const t = s < b.from ? (s - (b.from - ease)) / ease : s > b.to ? (b.to + ease - s) / ease : 1;
      if (t <= 0) continue;
      const k = clamp(t, 0, 1);
      drop = Math.max(drop, need * k * k * (3 - 2 * k));
    }
    return drop;
  }
  // the lateral offset to starboard: none at a berth, full out in the stream.
  function keep(s) {
    let k = 1;
    for (const stop of stops) k = Math.min(k, clamp((Math.abs(s - stop.s) - 8) / 70, 0, 1));
    k = Math.min(k, clamp(s / 60, 0, 1), clamp((trace.length - s) / 60, 0, 1));
    for (const b of bridges) if (s > b.from - 25 && s < b.to + 25) k = Math.min(k, 0.35);
    return kind.keep * k;
  }
  function under(s) {
    return bridges.some((b) => s >= b.from - 6 && s <= b.to + 6);
  }
  return {
    ...spec,
    class: kind,
    length: trace.length,
    sample: trace.sample,
    stops,
    bridges,
    dip,
    keep,
    under,
  };
}

// a boat on a line. dir is +1 toward the line's end, -1 back toward its start;
// next is the index of the stop it is heading for.
function boat(line, number, s, dir) {
  const b = { line, number, s, dir, speed: 0, dwell: 0, next: 0, clock: number * 1.37, wake: 0, called: -1 };
  aim(b);
  b.speed = line.class.cruise;
  return b;
}
function aim(b) {
  const { stops } = b.line;
  if (!stops.length) {
    b.next = -1;
    return;
  }
  if (b.dir > 0) {
    b.next = stops.findIndex((stop) => stop.s > b.s + 0.01);
    if (b.next < 0) b.next = stops.length - 1;
  } else {
    b.next = stops.findLastIndex((stop) => stop.s < b.s - 0.01);
    if (b.next < 0) b.next = 0;
  }
}
// the far end of the line in the boat's direction: the last stop, else the end.
function terminus(b) {
  const { stops, length } = b.line;
  if (!stops.length) return b.dir > 0 ? length : 0;
  return b.dir > 0 ? stops.at(-1).s : stops[0].s;
}
// put a boat alongside a stop, facing dir, its passengers boarding.
export function callAt(b, index, dir) {
  const { stops } = b.line;
  b.s = stops[index].s;
  b.dir = index === 0 ? 1 : index === stops.length - 1 ? -1 : dir;
  b.next = index;
  b.speed = 0;
  b.dwell = b.line.class.dwell;
  b.called = index;
}

export function advance(b, dt) {
  const { line } = b;
  const kind = line.class;
  b.clock += dt;
  b.arrived = false;
  if (b.dwell > 0) {
    b.dwell = Math.max(0, b.dwell - dt);
    if (b.dwell === 0) {
      const end = terminus(b);
      if (Math.abs(b.s - end) < 0.5) b.dir = -b.dir;
      b.called = -1;
      aim(b);
      // a boat leaving its stop should not call there again.
      if (line.stops[b.next] && Math.abs(line.stops[b.next].s - b.s) < 0.5) {
        b.next += b.dir;
        if (b.next < 0 || b.next >= line.stops.length) {
          b.dir = -b.dir;
          aim(b);
        }
      }
    }
    b.wake = Math.max(0, b.wake - dt * 0.6);
    return;
  }
  const target = b.next >= 0 ? line.stops[b.next].s : terminus(b);
  const gap = Math.max(0, (target - b.s) * b.dir);
  let goal = Math.min(kind.cruise, Math.sqrt(2 * kind.brake * gap) + 0.15);
  const ahead = b.s + b.dir * 25;
  if (line.under(b.s) || line.under(ahead)) goal = Math.min(goal, BRIDGE_SPEED);
  b.speed += clamp(goal - b.speed, -kind.brake * 1.6 * dt, kind.accel * dt);
  b.speed = Math.max(0, b.speed);
  const step = b.speed * dt;
  if (gap <= step + 0.02) {
    b.s = target;
    b.speed = 0;
    if (b.next >= 0) {
      b.dwell = kind.dwell;
      b.called = b.next;
      b.arrived = true;
    } else {
      // scenery launches turn at the end of their reach after a pause.
      b.dwell = kind.dwell;
      b.dir = -b.dir;
    }
  } else b.s += b.dir * step;
  b.wake += (clamp(b.speed / kind.cruise, 0, 1) - b.wake) * clamp(dt * 1.5, 0, 1);
}

// the boat's place on the water: position, heading (atan2 of the direction of
// travel, as the roads use), the surface height under it and a gentle bob.
export function boatPose(b) {
  const { line } = b;
  const kind = line.class;
  const p = line.sample(b.s);
  const fx = p.dx * b.dir,
    fz = p.dz * b.dir;
  // starboard of the direction of travel: (dx, dz) turned by -90 degrees about up.
  const side = line.keep(b.s);
  const x = p.x - fz * side,
    z = p.z + fx * side;
  const sway = Math.sin(b.clock * 1.31 + b.number) * 0.045 + Math.sin(b.clock * 0.53 + b.number * 2.1) * 0.03;
  const squat = 0.06 * b.wake;
  return {
    x,
    z,
    y: WATER + sway - squat - line.dip(b.s),
    dx: fx,
    dz: fz,
    heading: Math.atan2(fx, -fz),
    roll: Math.sin(b.clock * 0.97 + b.number * 0.7) * 0.018 * (kind.length < 20 ? 1 : 0.4),
    pitch: 0.012 * Math.sin(b.clock * 1.13 + b.number) + 0.02 * b.wake * (kind.length < 20 ? 1 : 0.3),
    dip: line.dip(b.s),
    wake: b.wake,
  };
}

// the whole fleet: boats spaced along every line, out and back.
export function waterService(lines, scenery = []) {
  const fleet = [];
  let number = 0;
  for (const line of [...lines, ...scenery]) {
    const n = Math.max(line.stops.length ? 2 : 1, Math.round((2 * line.length) / line.class.spacing));
    for (let k = 0; k < n; k++) {
      // spread the boats over the round trip; the second half sail back.
      const u = (k + 0.5) / n;
      const forward = u < 0.5;
      const s = (forward ? u * 2 : 2 - u * 2) * line.length;
      fleet.push(boat(line, 700 + number++, s, forward ? 1 : -1));
    }
  }
  let focus = null;
  return {
    lines,
    fleet,
    get focus() {
      return focus;
    },
    // board a line at one of its stops, heading toward dir (+1 or -1). the
    // nearest of the line's boats comes alongside. returns the boat.
    board(line, index, dir = 1) {
      const boats = fleet.filter((b) => b.line === line);
      const at = line.stops[index].s;
      const nearest = boats.sort((a, b) => Math.abs(a.s - at) - Math.abs(b.s - at))[0];
      callAt(nearest, index, dir);
      focus = nearest;
      return nearest;
    },
    leave() {
      focus = null;
    },
    update(dt) {
      for (const b of fleet) advance(b, dt);
    },
  };
}

// the stops still ahead of a boat in its direction of travel, nearest first.
export function stopsAhead(b) {
  const { stops } = b.line;
  const out = [];
  const from = b.dwell > 0 ? b.called + b.dir : b.next;
  for (let i = from; i >= 0 && i < stops.length; i += b.dir) out.push(stops[i]);
  return out;
}
