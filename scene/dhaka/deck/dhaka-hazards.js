// dhaka's road hazards: waterlogging after monsoon rain, a hartal closure, a
// vip motorcade hold and a traffic police checkpoint. this module only plans
// them from the simulation tick count and the monsoon toggle; the simulation
// enforces them (logic/src/hazards.rs) and gameplay.js draws them. the plan is
// a pure function of its inputs, so the same drive always meets the same water
// and the same closures.
const TICKS = 60;
const MINUTE = 60 * TICKS;

// low streets that flood when the drains back up. level is the depth at the
// centre on a full monsoon day, from 0 to 1. points sit on surveyed roads.
export const floods = [
  { id: "notunbazar", en: "Pragati Sarani at Notun Bazar", bn: "প্রগতি সরণি, নতুন বাজার", at: [-1989.6, -725.4], radius: 42, level: 0.95 },
  { id: "shahjadpur", en: "Bayzid Road, Shahjadpur", bn: "বায়েজিদ রোড, শাহজাদপুর", at: [-1277.6, -759.6], radius: 34, level: 0.8 },
  { id: "badda", en: "Middle Badda", bn: "মধ্য বাড্ডা", at: [-25.4, -950.7], radius: 36, level: 0.85 },
  { id: "niketan", en: "Niketan", bn: "নিকেতন", at: [806.8, 737.5], radius: 34, level: 0.7 },
  { id: "mohakhali", en: "Mohakhali", bn: "মহাখালী", at: [128.42, 1234.54], radius: 46, level: 1 },
  { id: "banani11", en: "Banani Road 11", bn: "বনানী রোড ১১", at: [-1082.4, 927.6], radius: 30, level: 0.6 },
  { id: "avenue", en: "Gulshan Avenue by Gulshan 1", bn: "গুলশান এভিনিউ, গুলশান ১", at: [-303.5, -4.9], radius: 28, level: 0.55 },
];

// timed closures inside a repeating ten minute cycle of driving time. each
// circle covers the whole carriageway, so a car must take another street.
export const CYCLE = 10 * MINUTE;
export const closures = [
  {
    id: "vip",
    kind: "vip",
    from: 1.5 * MINUTE,
    to: 3 * MINUTE,
    en: "VIP movement: New Airport Road held at Kakoli",
    bn: "ভিআইপি চলাচল: কাকলীতে রাস্তা বন্ধ",
    zones: [{ at: [-1824, 1567], radius: 16 }],
  },
  {
    id: "hartal",
    kind: "hartal",
    from: 5 * MINUTE,
    to: 8.5 * MINUTE,
    en: "Hartal: Banani Bridge and the Gulshan–Badda link are closed",
    bn: "হরতাল: বনানী সেতু ও গুলশান–বাড্ডা লিংক রোড বন্ধ",
    zones: [
      { at: [-1032.77, 462.88], radius: 7 },
      { at: [-5.6, -425.2], radius: 9 },
      { at: [-5, -374.3], radius: 9 },
    ],
  },
];

// a police checkpoint on the northbound carriageway of gulshan avenue.
export const checkpoint = {
  id: "checkpoint",
  en: "Traffic police checkpoint",
  bn: "ট্রাফিক পুলিশ চেকপোস্ট",
  at: [-938, 43],
  radius: 6.5,
  approach: 45,
};

// water rises over 45 seconds of monsoon rain and drains over 150 seconds once
// it stops. advance() takes simulation ticks, so pausing freezes the water.
export function floodClock(rise = 45 * TICKS, drain = 150 * TICKS) {
  let level = 0;
  return {
    get level() {
      return level;
    },
    advance(ticks, raining) {
      if (ticks > 0) level = raining ? Math.min(1, level + ticks / rise) : Math.max(0, level - ticks / drain);
      return level;
    },
  };
}

const near = (p, at, r) => Math.hypot(p[0] - at[0], p[1] - at[1]) < r;

// which closures are active at this point in the cycle. a closure never drops
// a barrier on top of the player: it waits until the car is clear of it.
export function activeClosures(clockTicks, player, held = new Set()) {
  const t = ((clockTicks % CYCLE) + CYCLE) % CYCLE;
  const active = [];
  for (const c of closures) {
    const due = t >= c.from && t < c.to;
    if (!due) {
      held.delete(c.id);
      continue;
    }
    if (!held.has(c.id) && player && c.zones.some((z) => near(player, z.at, z.radius + 6))) continue;
    held.add(c.id);
    active.push(c);
  }
  return active;
}

// the police wave most cars through. one in three is asked to stop; after a
// short, polite check the barrier lifts. rickshaws are always waved on.
export function createCheckpoint(def = checkpoint) {
  const state = { phase: "clear", visits: 0, stoppedTicks: 0, cooldown: 0 };
  // returns an event: "waved", "stop", "cleared" or "left", or null.
  function update(pose, ticks, vehicle, dTicks) {
    state.cooldown = Math.max(0, state.cooldown - dTicks);
    const p = [pose.x, pose.z];
    const inside = !pose.walking && near(p, def.at, def.approach);
    if (state.phase === "clear") {
      if (!inside || state.cooldown || Math.abs(pose.speed) < 1) return null;
      // the barrier never drops on the car itself.
      if (near(p, def.at, def.radius + 4)) return null;
      state.visits++;
      const pick = (Math.imul(state.visits, 2654435761) ^ Math.imul(Math.floor(ticks / MINUTE) + 7, 40503)) >>> 0;
      const stop = vehicle !== "rickshaw" && pick % 3 === 0;
      state.cooldown = 2 * MINUTE;
      if (!stop) return "waved";
      state.phase = "stopped";
      state.stoppedTicks = 0;
      return "stop";
    }
    // waiting for the driver to pull up and hold still beside the officer.
    if (!inside && !near(p, def.at, def.approach + 40)) {
      state.phase = "clear";
      return "left";
    }
    state.stoppedTicks = inside && Math.abs(pose.speed) < 0.3 ? state.stoppedTicks + dTicks : 0;
    if (state.stoppedTicks >= 3 * TICKS) {
      state.phase = "clear";
      return "cleared";
    }
    return null;
  }
  return {
    state,
    update,
    get blocking() {
      return state.phase === "stopped";
    },
  };
}

// the simulation's hazards string, see logic/src/hazards.rs. levels and
// positions are rounded so a slowly rising flood sends few updates.
export function encode(floodZones, barriers) {
  const n = (v) => String(Math.round(v * 10) / 10);
  const parts = [];
  for (const f of floodZones)
    if (f.depth >= 0.05) parts.push(["f", n(f.at[0]), n(f.at[1]), n(f.radius), String(Math.round(f.depth * 20) / 20)].join(","));
  for (const b of barriers) parts.push(["b", n(b.at[0]), n(b.at[1]), n(b.radius)].join(","));
  return parts.join(";");
}

// everything for one moment: floods with their current depth, the active
// closures, and the string to send. busy (a race or a flight) lifts barriers.
export function plan({ clockTicks, level, player, busy = false, stopped = false, held }) {
  const water = floods.map((f) => ({ ...f, depth: Math.round(f.level * level * 20) / 20 }));
  const active = busy ? [] : activeClosures(clockTicks, player, held);
  const barriers = active.flatMap((c) => c.zones);
  if (stopped && !busy) barriers.push({ at: checkpoint.at, radius: checkpoint.radius });
  return { water, active, barriers, zones: encode(water, barriers) };
}

// the street map with every closed stretch cut out, for a gps that detours.
// roads are { points, ... }; barriers are { at, radius }.
export function openRoads(roads, barriers) {
  const out = [];
  const blocked = ([x, z]) => barriers.some((b) => Math.hypot(x - b.at[0], z - b.at[1]) < b.radius + 2);
  for (const road of roads) {
    let piece = [];
    const cut = () => {
      if (piece.length > 1) out.push({ ...road, points: piece });
      piece = [];
    };
    for (let i = 0; i < road.points.length; i++) {
      const a = road.points[i];
      if (i > 0) {
        const b = road.points[i - 1];
        const steps = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 6);
        for (let s = 1; s < steps; s++) {
          const p = [b[0] + ((a[0] - b[0]) * s) / steps, b[1] + ((a[1] - b[1]) * s) / steps];
          if (blocked(p)) cut();
          else piece.push(p);
        }
      }
      if (blocked(a)) cut();
      else piece.push(a);
    }
    cut();
  }
  return out;
}
