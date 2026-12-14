// a simulated timetable for a fixed route: mrt line 6 and the bus routes.
// vehicles leave each terminal on a headway that depends on the hour, run a
// trapezoid speed profile between stops and dwell at each one. a vehicle's
// state is a pure function of the service clock (seconds of the day), so the
// same clock always shows the same trains and buses. there is no rendering.

const DAY = 86400;

// time to cover d metres from rest to rest, cruising at v with acceleration a.
function runTime(d, v, a) {
  return d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a);
}

// distance covered t seconds into such a run.
function runDistance(d, v, a, t) {
  const T = runTime(d, v, a);
  t = Math.max(0, Math.min(T, t));
  if (d >= (v * v) / a) {
    const ramp = v / a;
    if (t < ramp) return 0.5 * a * t * t;
    if (t > T - ramp) return d - 0.5 * a * (T - t) ** 2;
    return 0.5 * a * ramp * ramp + v * (t - ramp);
  }
  const half = T / 2;
  return t < half ? 0.5 * a * t * t : d - 0.5 * a * (T - t) ** 2;
}

function speedAt(d, v, a, t) {
  const T = runTime(d, v, a);
  if (t <= 0 || t >= T) return 0;
  return Math.min(a * t, a * (T - t), d >= (v * v) / a ? v : Infinity);
}

// the start of the clock's day and the seconds into it. the day is found by
// division, not by ((clock % DAY) + DAY) % DAY: adding DAY rounds away the
// clock's low bits, so base came out a few 1e-12 off zero and a vehicle's start
// (base + its departure) differed from frame to frame. a bus is keyed and the
// ridden one found by that start, so each must be the same number every frame.
function dayOf(clock) {
  const base = Math.floor(clock / DAY) * DAY;
  return { base, c: clock - base };
}

// spec: { length, stops: [s...] ascending, circular, cruise, accel, dwell,
//         headway(secondsOfDay) -> seconds or 0 when closed, open: [from, to] }
export function lineService(spec) {
  const { length, cruise, accel, dwell } = spec;
  const directions = spec.circular ? [1] : [1, -1];
  // per direction: stop positions along travel (from the start), and the
  // arrival and departure times of one trip.
  const trips = new Map();
  for (const dir of directions) {
    const along = dir > 0 ? spec.stops.map((s) => s) : spec.stops.map((s) => length - s).reverse();
    const arrive = [0],
      depart = [dwell];
    for (let i = 1; i < along.length; i++) {
      arrive.push(depart[i - 1] + runTime(along[i] - along[i - 1], cruise, accel));
      depart.push(arrive[i] + dwell);
    }
    const index = dir > 0 ? along.map((_, i) => i) : along.map((_, i) => along.length - 1 - i);
    trips.set(dir, { along, arrive, depart, index, duration: depart.at(-1) });
  }
  // the departures from each terminal over a day, following the headway.
  const starts = new Map();
  for (const dir of directions) {
    const list = [];
    const [open, close] = spec.open;
    for (let t = open + (dir > 0 ? 0 : spec.offset ?? 0); t <= close; ) {
      list.push(t);
      t += spec.headway(t) || 600;
    }
    starts.set(dir, list);
  }

  // where a vehicle is: path distance s (always measured from the path's start),
  // its travel direction, speed, and the stop it is calling at (or -1).
  function state(vehicle, clock) {
    const trip = trips.get(vehicle.dir);
    const t = clock - vehicle.start;
    if (t < 0 || t > trip.duration) return null;
    const { along, arrive, depart } = trip;
    let i = 0;
    while (i + 1 < along.length && arrive[i + 1] <= t) i++;
    let s, speed, at;
    if (t < depart[i] || i === along.length - 1) {
      s = along[i];
      speed = 0;
      at = trip.index[i];
    } else {
      const d = along[i + 1] - along[i];
      s = along[i] + runDistance(d, cruise, accel, t - depart[i]);
      speed = speedAt(d, cruise, accel, t - depart[i]);
      at = -1;
    }
    const doors = at >= 0 ? Math.min(1, Math.min(t - arrive[i], depart[i] - t) / 2.5) : 0;
    return {
      dir: vehicle.dir,
      s: vehicle.dir > 0 ? s : length - s,
      speed,
      stop: at,
      doors: Math.max(0, doors),
      next: at >= 0 ? (i + 1 < along.length ? trip.index[i + 1] : -1) : trip.index[i + 1],
      done: i === along.length - 1 && t >= arrive[i],
    };
  }

  // every vehicle on the line at a clock time.
  function running(clock) {
    const { base, c } = dayOf(clock);
    const out = [];
    for (const dir of directions) {
      const { duration } = trips.get(dir);
      for (const start of starts.get(dir)) {
        if (start > c) break;
        if (c - start <= duration) out.push({ dir, start: base + start });
      }
    }
    return out;
  }

  // the next vehicle that calls at stop k going dir, from a clock time,
  // including one standing there now. looks into tomorrow after the last one.
  function nextCall(k, dir, clock) {
    const trip = trips.get(dir);
    const i = trip.index.indexOf(k);
    if (i < 0 || (i === trip.along.length - 1 && !spec.circular)) return null;
    const { base, c } = dayOf(clock);
    for (const day of [0, DAY])
      for (const start of starts.get(dir)) {
        const arrive = base + day + start + trip.arrive[i];
        if (arrive + dwell > clock) return { vehicle: { dir, start: base + day + start }, arrive, depart: arrive + dwell };
      }
    return null;
  }

  // when a vehicle reaches each stop after index k, for the ride's stop list.
  function calls(vehicle) {
    const trip = trips.get(vehicle.dir);
    return trip.index.map((stop, i) => ({ stop, arrive: vehicle.start + trip.arrive[i], depart: vehicle.start + trip.depart[i] }));
  }

  return { directions, state, running, nextCall, calls, trips, starts, length };
}

// mrt line 6 headways, after dmtcl's late-2025 timetable as reported by the
// press: 6 minutes at the peaks, 8 off-peak and 10 early, late and on the
// shoulders. the timetable itself is simulated.
export function metroHeadway(seconds) {
  const h = (((seconds % DAY) + DAY) % DAY) / 3600;
  if ((h >= 7.5 && h < 11) || (h >= 16 && h < 20)) return 360;
  if (h >= 11 && h < 16) return 480;
  return 600;
}
