// daytime swimmers at the gulshan lake park pond, hatirjheel and the gulshan
// lake: a few people doing lengths and floating, who keep clear of boats and
// of the player. no rendering here; water-effects.js draws them with the
// pedestrian rig (deck/pedestrians.js, p.swim). each site has its own seeded
// stream, so the same steps always give the same swimmers.
import { SITES } from "./water-areas.js";
import { SWIM, waterAt as defaultWater } from "./water-physics.js";

// nobody swims at night or in a monsoon storm.
export const SWIM_HOURS = [7, 17.5];
export function swimmingWeather({ hour = 12, raining = false } = {}) {
  return hour >= SWIM_HOURS[0] && hour < SWIM_HOURS[1] && !raining;
}
// swimmers appear when the player comes within this many metres of a site.
export const NEAR = 420;
export const STROKE_SPEED = 0.75;
// how far a swimmer keeps from a boat's hull and from the player.
export const BOAT_CLEARANCE = 22;
export const PLAYER_CLEARANCE = 5;

function stream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createSwimmers({ sites = SITES, water = defaultWater, seed = 17 } = {}) {
  const groups = new Map();
  // open water a swimmer can be in: deep enough, not under a bridge or on a jetty.
  const swimmable = (x, z) => {
    const w = water(x, z);
    return w.wet && !w.deck && w.kind !== "flood" && w.depth >= SWIM + 0.15 ? w : null;
  };
  function target(site, random) {
    for (let i = 0; i < 16; i++) {
      const a = random() * 2 * Math.PI,
        r = Math.sqrt(random()) * site.radius;
      const x = site.x + Math.cos(a) * r,
        z = site.z + Math.sin(a) * r;
      if (swimmable(x, z)) return [x, z];
    }
    return [site.x, site.z];
  }
  function spawn(site, index) {
    const random = stream(seed * 7919 + index * 104729);
    const people = [];
    for (let k = 0; k < site.count; k++) {
      const [x, z] = target(site, random);
      const heading = random() * 2 * Math.PI;
      const surface = water(x, z).surface;
      people.push({
        site: site.id,
        x,
        z,
        y: surface,
        heading,
        yaw: Math.PI - heading,
        scale: 0.94 + 0.12 * random(),
        style: Math.floor(random() * 1e6) + 31,
        swim: { stroke: random() * 6.28, motion: 0, dive: 0 },
        state: "float",
        timer: 1 + 4 * random(),
        goal: target(site, random),
        speed: 0,
        random,
      });
    }
    return people;
  }
  function move(s, site, dt, boats, player) {
    const r = s.random;
    s.timer -= dt;
    // steer away from boats and the player, whatever else they are doing.
    let ax = 0,
      az = 0,
      fleeing = false;
    for (const b of boats) {
      const dx = s.x - b.x,
        dz = s.z - b.z,
        d = Math.hypot(dx, dz);
      if (d < BOAT_CLEARANCE && d > 0.01) {
        const w = (BOAT_CLEARANCE - d) / BOAT_CLEARANCE;
        ax += (dx / d) * w * 3;
        az += (dz / d) * w * 3;
        fleeing = true;
      }
    }
    if (player) {
      const dx = s.x - player.x,
        dz = s.z - player.z,
        d = Math.hypot(dx, dz);
      if (d < PLAYER_CLEARANCE && d > 0.01) {
        ax += (dx / d) * (PLAYER_CLEARANCE - d);
        az += (dz / d) * (PLAYER_CLEARANCE - d);
        fleeing = true;
      }
    }
    if (s.state === "float" && (s.timer <= 0 || fleeing)) {
      s.state = "stroke";
      s.timer = 14 + 16 * r();
    }
    if (s.state === "stroke") {
      let gx = s.goal[0] - s.x,
        gz = s.goal[1] - s.z;
      const far = Math.hypot(gx, gz);
      if (far < 2 && !fleeing) {
        s.state = "float";
        s.timer = 3 + 6 * r();
        s.goal = target(site, r);
      } else {
        gx = gx / Math.max(far, 0.01) + ax;
        gz = gz / Math.max(far, 0.01) + az;
        const want = Math.atan2(gx, -gz);
        s.heading += Math.max(-1, Math.min(1, wrap(want - s.heading))) * 1.1 * dt;
      }
      if (s.timer <= 0) s.goal = target(site, r);
    }
    const goal = s.state === "stroke" ? STROKE_SPEED * (fleeing ? 1.4 : 1) : 0;
    s.speed += Math.max(-1, Math.min(1, goal - s.speed)) * 0.8 * dt;
    s.swim.motion += Math.max(-1, Math.min(1, (s.state === "stroke" ? 1 : 0) - s.swim.motion)) * 0.7 * dt;
    s.swim.stroke += dt * (1.3 + 1.6 * s.swim.motion);
    const fx = Math.sin(s.heading),
      fz = -Math.cos(s.heading);
    const nx = s.x + fx * s.speed * dt,
      nz = s.z + fz * s.speed * dt;
    const w = swimmable(nx, nz);
    if (w && Math.hypot(nx - site.x, nz - site.z) < site.radius * 1.35) {
      s.x = nx;
      s.z = nz;
      s.y = w.surface;
    } else {
      // the bank, a deck or the edge of the swimming spot: turn for open water.
      s.goal = target(site, r);
      s.heading += Math.PI * 0.5 * dt;
      s.speed *= 0.5;
    }
    s.yaw = Math.PI - s.heading;
  }
  return {
    // returns this frame's swimmers (each one drawable by createPeople).
    step(dt, { eye = null, hour = 12, raining = false, boats = [], player = null } = {}) {
      const out = [];
      const open = swimmingWeather({ hour, raining });
      sites.forEach((site, index) => {
        const near = eye && Math.hypot(eye.x - site.x, eye.z - site.z) < NEAR;
        if (!open || !near) {
          groups.delete(site.id);
          return;
        }
        let group = groups.get(site.id);
        if (!group) groups.set(site.id, (group = spawn(site, index)));
        for (const s of group) {
          move(s, site, Math.min(dt, 0.1), boats, player);
          out.push(s);
        }
      });
      return out;
    },
    get active() {
      return groups.size > 0;
    },
  };
}
