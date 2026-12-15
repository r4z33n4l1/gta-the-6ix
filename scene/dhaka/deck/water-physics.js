// one water query for everything in dhaka: the player, the car, the boats,
// swimmers and splashes. logic/src/water.rs is the same algorithm over the same
// numbers (water-areas.js, printed for rust as logic/src/water_data.rs), so the
// simulation and the deck agree on where the water is. no three.js and no dom:
// the tests and the generator read exactly this module.
//
//   waterAt(x, z, floods?) -> { wet, surface, depth, flow: [x, z], kind, deck, area }
//
// see scene/dhaka/water-physics.md for the contract other threads build on.
import { AREAS, DECKS } from "./water-areas.js";

// rust stores the kind as its index here.
export const KINDS = ["lake", "river", "pond", "flood"];
// a bank shelves from SHORE metres at the mapped edge, SLOPE metres deeper for
// every metre out, down to the area's own depth.
export const SHORE = 0.3;
export const SLOPE = 0.35;
// on foot: wading from WADE, swimming from SWIM, standing again below UNSWIM.
export const WADE = 0.25;
export const SWIM = 1.15;
export const UNSWIM = 0.95;
// a car floats off its wheels in this much water.
export const CAR_FLOAT = 0.7;
// a full dive takes the swimmer's eye this far under the surface.
export const DIVE = 1.6;
// a swimmer's feet hang this far below the surface (their eye is SWIM_EYE above it).
export const SWIM_FEET = 1.36;
export const SWIM_EYE = 0.32;
// a car in the water floats for FLOAT seconds, then settles by SETTLE.
export const FLOAT = 3;
export const SETTLE = 9;
// what a deck over the water is: a road bridge (walk and drive on it, swim
// under it) or a jetty (climb out onto it).
export const BRIDGE = 1;
export const JETTY = 2;

export const DRY = Object.freeze({ wet: false, surface: 0, depth: 0, flow: [0, 0], kind: null, deck: 0, area: null });

// even-odd over every ring, so a hole (an island) is dry.
export function inside(rings, x, z) {
  let hit = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const ax = r[j],
        az = r[j + 1],
        bx = r[i],
        bz = r[i + 1];
      if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) hit = !hit;
    }
  }
  return hit;
}

function segment2(x, z, ax, az, bx, bz) {
  const ex = bx - ax,
    ez = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / Math.max(1e-6, ex * ex + ez * ez)));
  const dx = x - (ax + ex * t),
    dz = z - (az + ez * t);
  return dx * dx + dz * dz;
}

// metres to the nearest mapped bank (any ring's edge).
export function shoreDistance(rings, x, z) {
  let best = Infinity;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      best = Math.min(best, segment2(x, z, r[j], r[j + 1], r[i], r[i + 1]));
  return Math.sqrt(best);
}

// standing floodwater from the hazards string the deck sends rust (hazards.rs):
// "f,x,z,radius,level" entries; a malformed list is ignored as a whole.
export function parseFloods(raw = "") {
  if (!raw) return [];
  const out = [];
  const entries = raw.split(";");
  if (entries.length > 48) return [];
  for (const entry of entries) {
    const parts = entry.split(",");
    const [x, z, r, level] = parts.slice(1).map((s) => Number(s.trim()));
    if (parts[0].trim() === "b") continue;
    if (parts[0].trim() !== "f" || parts.length !== 5 || ![x, z, r, level].every(Number.isFinite)) return [];
    out.push({ x, z, r, level });
  }
  return out;
}

// hazards.rs depth(): a smooth bowl, deepest at the centre.
export function floodDepth(floods, x, z) {
  let depth = 0;
  for (const f of floods ?? []) {
    const d2 = (x - f.x) ** 2 + (z - f.z) ** 2;
    const r2 = f.r * f.r;
    if (d2 < r2) {
      const t = 1 - d2 / r2;
      depth = Math.max(depth, f.level * t * (2 - t));
    }
  }
  return depth;
}

// build a query over any set of areas and decks (the tests use small ones).
export function makeWater(areas = AREAS, decks = DECKS) {
  return function waterAt(x, z, floods) {
    let surface = -Infinity,
      depth = 0,
      main = null;
    for (const a of areas) {
      const [x0, z0, x1, z1] = a.box;
      if (x < x0 || x > x1 || z < z0 || z > z1 || !inside(a.rings, x, z)) continue;
      const d = Math.min(a.depth, SHORE + SLOPE * shoreDistance(a.rings, x, z));
      surface = Math.max(surface, a.surface);
      if (!main || d > depth) {
        main = a;
        depth = d;
      }
    }
    if (!main) {
      const flood = floodDepth(floods, x, z);
      if (flood <= 0) return DRY;
      // street floodwater stands on the street, so its surface is its depth.
      return { wet: true, surface: flood, depth: flood, flow: [0, 0], kind: "flood", deck: 0, area: null };
    }
    let deck = 0;
    for (const [ax, az, bx, bz, half, type] of decks)
      if (type > deck && segment2(x, z, ax, az, bx, bz) <= half * half) deck = type;
    // a river runs slower in its shallows.
    const share = main.depth > 0 ? depth / main.depth : 0;
    return {
      wet: true,
      surface,
      depth,
      flow: [main.flow[0] * share, main.flow[1] * share],
      kind: main.kind,
      deck,
      area: main.id,
    };
  };
}

export const waterAt = makeWater();

// the dive a swimmer can reach in this much water, 0 to 1.
export const deepest = (depth) => Math.max(0, Math.min(1, (depth - 0.45) / DIVE));

// rust publishes "water" as
//   swim,dive,surface,depth,kind,sunk,carSurface,splashes
// (kind is the index in KINDS, 255 when dry). empty when everything is dry.
export function parseWaterPose(raw) {
  if (!raw) return null;
  const v = raw.split(",").map(Number);
  if (v.length !== 8 || !v.every(Number.isFinite)) return null;
  const [swim, dive, surface, depth, kind, sunk, carSurface, splashes] = v;
  return { swimming: swim === 1, dive, surface, depth, kind: KINDS[kind] ?? null, sunk, carSurface, splashes };
}

// how far a car in the water sits below the surface, t seconds after it went in:
// it floats with the doors at the waterline, then settles with the roof awash.
export function carSink(t) {
  if (t <= 0) return 0;
  if (t < FLOAT) return 0.3 + 0.06 * (t / FLOAT);
  const u = Math.min(1, (t - FLOAT) / (SETTLE - FLOAT));
  return 0.36 + 0.82 * u * u * (3 - 2 * u);
}
