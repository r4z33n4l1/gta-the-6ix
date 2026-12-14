// what dhaka sounds like at a place and an hour: plain numbers, no audio nodes,
// so the tests read the same mix the game plays. levels are gains on the street
// bus; rates are events per second near the listener.

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (t) => t * t * (3 - 2 * t);
// a soft bump that is 1 at the centre hour and 0 beyond `width` hours away.
const around = (hour, centre, width) => smooth(clamp(1 - Math.abs(hour - centre) / width, 0, 1));

// 0 at night, 1 in full daylight; dhaka's dawn and dusk are short.
export const daylight = (hour) => clamp(Math.min((hour - 5) / 1.5, (19 - hour) / 1.5), 0, 1);

// house crows gather and shout at first light and again before dusk, chatter
// through the day and fall silent after dark. rain sends them under the eaves.
export function crowRate(hour, wet = 0) {
  const day = daylight(hour);
  const roost = Math.max(around(hour, 6.2, 1.4), around(hour, 17.8, 1.3));
  return (0.05 * day + 0.32 * roost) * (1 - 0.75 * wet);
}

// bazaars open mid-morning, ease off in the afternoon heat and peak after work.
export function marketHours(hour) {
  return clamp(0.15 + 0.55 * around(hour, 11.5, 3) + 0.85 * around(hour, 19, 3.2), 0, 1) * (hour < 6.5 ? 0.2 : 1);
}

// how near the listener is to the places in `spots` of a kind, 0 to 1. sound
// carries past the crowd's edge, so the reach is a little over the radius.
export function nearKind(x, z, spots, kind, reach = 1.8) {
  let best = 0;
  for (const s of spots) {
    if (s.kind !== kind) continue;
    const r = s.radius * reach;
    const d = Math.hypot(x - s.at[0], z - s.at[1]);
    if (d < r) best = Math.max(best, smooth(1 - d / r));
  }
  return best;
}

// water as flat segments: lake and river shores plus the boat routes, which
// keep to open water. `river` marks the buriganga and its launch routes.
export function waterSegments({ water = [], lines = [], scenery = [] }) {
  const out = [];
  const add = (points, river) => {
    for (let i = 1; i < points.length; i++)
      out.push(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1], river ? 1 : 0);
  };
  for (const body of water) {
    const river = /buriganga|river/i.test(body.name ?? "");
    for (const polygon of body.polygons) for (const ring of polygon) add(ring, river);
  }
  for (const line of [...lines, ...scenery]) add(line.points, line.kind === "launch" || line.kind === "crossing");
  return Float32Array.from(out);
}

// distance to the nearest water and whether that water is the river.
export function nearestWater(x, z, segments) {
  let best = Infinity,
    river = 0;
  for (let i = 0; i < segments.length; i += 5) {
    const ax = segments[i],
      az = segments[i + 1],
      dx = segments[i + 2] - ax,
      dz = segments[i + 3] - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (d < best) {
      best = d;
      river = segments[i + 4];
    }
  }
  return { distance: best, river };
}

// water reads from a few hundred metres off; at the shore it is 1.
export const waterLevel = (distance) => smooth(clamp(1 - (distance - 25) / 320, 0, 1));

// the whole street plan for one moment.
//   hour: game clock. wet: 0 dry, 1 downpour. activity: hourly traffic profile.
//   traffic: nearby moving weight. jam: waiting vehicles. inside: in a cabin.
//   market, circle: nearness to a bazaar or a busy junction. water, river: shore nearness.
export function soundscape({ hour, wet = 0, activity = 1, traffic = 0, jam = 0, inside = false, market = 0, circle = 0, water = 0, river = 0 }) {
  const day = daylight(hour);
  const cabin = inside ? 0.55 : 1;
  const busy = clamp(0.45 * activity + 0.45 * Math.min(1.5, traffic) + 0.06 * jam, 0, 1.4);
  const bazaar = market * marketHours(hour);
  // a bus stand is wherever buses bunch: junctions, bazaars and any jam.
  const stand = clamp(0.4 * circle + 0.5 * market + 0.08 * jam, 0, 1) * (0.25 + 0.75 * day) * activity;
  const dry = 1 - 0.6 * wet;
  return {
    crows: crowRate(hour, wet) * (inside ? 0.7 : 1) * (1 - 0.5 * bazaar),
    conductors: 0.22 * stand * dry,
    vendors: 0.32 * bazaar * dry,
    clatter: 0.5 * bazaar * dry,
    passes: (0.12 + 0.5 * busy) * (0.35 + 0.65 * day),
    swarm: cabin * 0.022 * busy * (0.4 + 0.6 * day),
    market: cabin * 0.03 * bazaar * (1 + 0.3 * day),
    tin: wet * (inside ? 0.05 : 0.085) * (0.6 + 0.4 * Math.max(market, circle, 1 - water)),
    lap: cabin * 0.05 * water * (1 - 0.5 * wet),
    boats: cabin * 0.012 * water * (0.3 + 0.7 * day),
    // a launch wails every minute or so on the river; water taxis toot on the lake.
    launch: water * (river ? 0.022 : 0.004),
    toots: water * (river ? 0.01 : 0.03) * (0.3 + 0.7 * day),
  };
}

// poisson spacing, so a rate of 0.2 is one event every five seconds on average.
export const wait = (rate, random = Math.random) => -Math.log(1 - random() * 0.98) / Math.max(1e-3, rate);

// run queued work in idle time, a slice at a time, so building the street never
// lands on the frame that handles a key press. later() is the scheduler.
export function idleQueue(later = defaultLater, budget = 4) {
  const steps = [];
  let scheduled = false;
  function run(deadline) {
    scheduled = false;
    const end = performance.now() + budget;
    do steps.shift()?.();
    while (steps.length && (deadline?.timeRemaining ? deadline.timeRemaining() > budget : performance.now() < end));
    if (steps.length) kick();
  }
  function kick() {
    if (scheduled || !steps.length) return;
    scheduled = true;
    later(run);
  }
  return {
    add(...work) {
      steps.push(...work);
      kick();
    },
    get pending() {
      return steps.length;
    },
  };
}

function defaultLater(run) {
  if (globalThis.requestIdleCallback) requestIdleCallback(run, { timeout: 400 });
  else setTimeout(run, 30);
}
