// ride-hail and rickshaw fares. everything here is a pure function of the
// simulation's published pose (position, speed, slip, impact and tick count),
// so a replayed drive always earns the same fare, rating and tip. no dom, no
// wall clock and no randomness: offers come from a hash of the trip number.
import { carStands, passengers, rickshawStands } from "./fare-places.js";

const TICKS = 60;

// the two apps are fictional. fares are in taka, roughly Dhaka's going rates.
export const modes = {
  car: {
    id: "car", app: "Shohor", bn: "শহর", label: "Shohor Car", labelBn: "শহর কার",
    base: 40, perKm: 22, perMin: 3, minimum: 120,
    pace: 22, limit: 70, near: [1200, 4800], stands: carStands,
  },
  cng: {
    id: "cng", app: "Shohor", bn: "শহর", label: "Shohor CNG", labelBn: "শহর সিএনজি",
    base: 35, perKm: 16, perMin: 2, minimum: 80,
    pace: 20, limit: 55, near: [1000, 4200], stands: carStands,
  },
  // a pedal rickshaw is hailed on a side street for a short hop. avenues such
  // as gulshan avenue and kamal ataturk are closed to rickshaws.
  rickshaw: {
    id: "rickshaw", app: "Tring", bn: "ট্রিং", label: "Tring Rickshaw", labelBn: "ট্রিং রিকশা",
    base: 30, perKm: 25, perMin: 1, minimum: 40,
    pace: 9, limit: Infinity, near: [300, 1700], stands: rickshawStands, sideRoads: true,
  },
};

export const modeFor = (vehicle) => modes[vehicle] ?? modes.car;

// a stable 0..1 value from two integers.
export function unit(n, salt = 0) {
  let h = (Math.imul(n | 0, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const round10 = (n) => Math.round(n / 10) * 10;
const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function quote(mode, metres, seconds) {
  const fare = mode.base + (mode.perKm * metres) / 1000 + (mode.perMin * seconds) / 60;
  return Math.max(mode.minimum, round10(fare));
}

// a fair trip time through dhaka traffic, plus time to load up.
export const expectedSeconds = (mode, metres) => Math.round(25 + metres / (mode.pace / 3.6));

// choose the next offer: a pickup among the stands nearest the driver and a
// drop-off a sensible trip away. route(a, b) returns { length, points } or null.
export function chooseOffer({ mode, serial, position, route }) {
  const stands = mode.stands;
  const nearest = [...stands].sort((a, b) => hypot(a.at, position) - hypot(b.at, position) || (a.id < b.id ? -1 : 1));
  const choices = nearest.slice(0, Math.min(4, nearest.length));
  const offset = Math.floor(unit(serial, 1) * choices.length);
  const others = (pickup) => stands.filter((s) => s !== pickup);
  for (let i = 0; i < choices.length; i++) {
    const pickup = choices[(offset + i) % choices.length];
    const drops = others(pickup);
    const first = Math.floor(unit(serial, 2) * drops.length);
    // each try is a street search, so a handful per pickup keeps the frame smooth.
    for (let j = 0; j < Math.min(drops.length, 6); j++) {
      const drop = drops[(first + j) % drops.length];
      const trip = route(pickup.at, drop.at);
      if (!trip || trip.length < mode.near[0] || trip.length > mode.near[1]) continue;
      const [name, nameBn] = passengers[Math.floor(unit(serial, 3) * passengers.length)];
      const seconds = expectedSeconds(mode, trip.length);
      return {
        serial,
        mode: mode.id,
        pickup,
        drop,
        passenger: { name, nameBn },
        metres: Math.round(trip.length),
        expected: seconds,
        estimate: quote(mode, trip.length, seconds),
        points: trip.points,
      };
    }
  }
  return null;
}

// a trip from acceptance to drop-off. feed it every new pose; it reports
// "arrived" near the pickup, "boarded" after a short stop, then "complete".
export function createTrip(offer, mode = modes[offer.mode]) {
  const trip = {
    offer,
    phase: "pickup",
    stopTicks: 0,
    rideTicks: 0,
    harsh: 0,
    impacts: 0,
    speedingTicks: 0,
    mainRoadTicks: 0,
    wet: false,
    result: null,
    update,
  };
  let last = null,
    harshCooldown = 0,
    lastImpact = 0;
  const stopRadius = mode.sideRoads ? 12 : 16;

  function waitAt(pose, point, step) {
    const still = !pose.walking && Math.abs(pose.speed) < 0.5 && hypot([pose.x, pose.z], point) <= stopRadius;
    trip.stopTicks = still ? trip.stopTicks + step : 0;
    return trip.stopTicks;
  }

  // road: { depth, main } at the car, from the deck's hazards and street map.
  function update(pose, road = {}) {
    if (trip.phase === "complete") return null;
    // ticks restart from zero when the world does; never count backwards.
    const step = last && pose.ticks > last.ticks ? Math.min(30, pose.ticks - last.ticks) : 0;
    const previous = last;
    last = pose;
    if (trip.phase === "pickup") {
      if (waitAt(pose, offer.pickup.at, step) >= 1.5 * TICKS) {
        trip.phase = "ride";
        trip.stopTicks = 0;
        return "boarded";
      }
      return null;
    }
    // riding: the passenger notices time, slams, scrapes and speed.
    trip.rideTicks += step;
    if (step && previous) {
      const dt = step / TICKS;
      const accel = (Math.abs(pose.speed) - Math.abs(previous.speed)) / dt;
      harshCooldown = Math.max(0, harshCooldown - step);
      // a keyboard brake is all or nothing, so only a stamp from over 50 km/h counts.
      const slam = accel < -9 && Math.abs(previous.speed) > 14;
      const slide = pose.slip > 0.4 && Math.abs(pose.speed) > 4;
      if ((slam || slide) && !harshCooldown) {
        trip.harsh++;
        harshCooldown = TICKS;
      }
      if (Math.abs(pose.speed) * 3.6 > mode.limit) trip.speedingTicks += step;
      if (mode.sideRoads && road.main && Math.abs(pose.speed) > 0.5) trip.mainRoadTicks += step;
      if (!mode.sideRoads && (road.depth ?? 0) > 0.35) trip.wet = true;
    }
    if (pose.impact > lastImpact + 0.12) trip.impacts++;
    lastImpact = pose.impact;
    if (waitAt(pose, offer.drop.at, step) >= 1 * TICKS) {
      trip.phase = "complete";
      trip.result = settle(trip, mode);
      return "complete";
    }
    return null;
  }
  return trip;
}

// the fare, a 1..5 rating and the tip for a finished ride.
export function settle(trip, mode) {
  const { offer } = trip;
  const seconds = Math.round(trip.rideTicks / TICKS);
  const fare = quote(mode, offer.metres, seconds);
  const notes = [];
  let score = 5;
  const late = seconds / offer.expected;
  if (late > 1) {
    const cut = Math.min(2, (late - 1) * 2);
    score -= cut;
    if (cut >= 0.25) notes.push({ en: "Late by " + clock(seconds - offer.expected), bn: "দেরি" });
  } else if (late < 0.8) notes.push({ en: "Quick trip", bn: "দ্রুত যাত্রা" });
  if (trip.harsh) {
    score -= Math.min(1.5, 0.3 * trip.harsh);
    notes.push({ en: "Rough driving ×" + trip.harsh, bn: "ঝাঁকুনি" });
  }
  if (trip.impacts) {
    score -= Math.min(2, 0.6 * trip.impacts);
    notes.push({ en: "Bumps ×" + trip.impacts, bn: "ধাক্কা" });
  }
  const speeding = Math.floor(trip.speedingTicks / (6 * TICKS));
  if (speeding) {
    score -= Math.min(1, 0.25 * speeding);
    notes.push({ en: "Too fast", bn: "অতিরিক্ত গতি" });
  }
  if (trip.wet) {
    score -= 0.3;
    notes.push({ en: "Wet shoes", bn: "ভেজা জুতা" });
  }
  const avenue = Math.floor(trip.mainRoadTicks / (10 * TICKS));
  if (avenue) {
    score -= Math.min(1.5, 0.4 * avenue);
    notes.push({ en: "Rode on a main road", bn: "বড় রাস্তায় রিকশা" });
  }
  if (!notes.length || (notes.length === 1 && late < 0.8)) notes.unshift({ en: "Smooth ride", bn: "আরামদায়ক যাত্রা" });
  const rating = Math.max(1, Math.min(5, Math.round(score * 10) / 10));
  const stars = Math.round(rating);
  const tip = stars >= 5 ? round10(fare * 0.15) + (late < 0.8 ? 20 : 0) : stars === 4 ? round10(fare * 0.05) : 0;
  return { fare, tip, total: fare + tip, rating, stars, seconds, metres: offer.metres, notes };
}

export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

// a coarse grid over the street map: is this point on a main road? used to
// keep rickshaws honest. roads are { points, width, one }.
export function roadIndex(roads, isMain, cell = 40) {
  const grid = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const road of roads) {
    const main = isMain(road);
    const pts = road.points;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1],
        [bx, bz] = pts[k];
      const segment = { ax, az, bx, bz, main, half: (road.width || 6) / 2 + 1.5 };
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / cell));
      const seen = new Set();
      for (let s = 0; s <= steps; s++) {
        const x = ax + ((bx - ax) * s) / steps,
          z = az + ((bz - az) * s) / steps;
        const id = key(Math.floor(x / cell), Math.floor(z / cell));
        if (seen.has(id)) continue;
        seen.add(id);
        if (!grid.has(id)) grid.set(id, []);
        grid.get(id).push(segment);
      }
    }
  }
  // the road under a point: the nearest segment whose half width covers it.
  return function at(x, z) {
    let best = null,
      bestD = Infinity;
    const i0 = Math.floor(x / cell),
      j0 = Math.floor(z / cell);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++)
        for (const s of grid.get(key(i, j)) ?? []) {
          const dx = s.bx - s.ax,
            dz = s.bz - s.az;
          const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
          const d = Math.hypot(s.ax + dx * t - x, s.az + dz * t - z);
          if (d <= s.half && d < bestD) {
            best = s;
            bestD = d;
          }
        }
    return best ? { main: best.main } : null;
  };
}
