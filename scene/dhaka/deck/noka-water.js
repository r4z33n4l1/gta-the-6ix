// the water a noka floats on, and a thin waterAt(x, z) over it with the same
// signature as dhaka/water-physics's shared water api: { wet, surface, depth,
// flow: [x, z], kind }. when that module lands, waterAt comes from it and this
// file keeps only nokaWorld(), the exact numbers the noka's collisions (and
// noka.rs) are tested against.
import { water, lines, scenery } from "./water-routes.js";
import { banani, bridges, walls, piers, flow, ghats } from "./noka-waters.js";
import { WATER, createWaters } from "./noka-physics.js";

export { ghats };

// areas in the order noka_water.rs lists them.
export function nokaWorld() {
  const areas = [
    ...water.flatMap((a) => a.polygons.map(([outer]) => ({ id: a.name, kind: a.name === "Buriganga" ? "river" : "lake", rings: [outer] }))),
    { id: "Banani Lake", kind: "lake", rings: [banani] },
  ];
  const line = flow.ids.flatMap((id) => [...lines, ...scenery].find((l) => l.id === id).points);
  return { areas, bridges, walls, piers, flow: { line, speed: flow.speed } };
}

let shared = null;
export function nokaWaters() {
  return (shared ??= createWaters(nokaWorld()));
}

// the shared water api's shape over the noka's waters.
export function waterAt(x, z) {
  const w = nokaWaters();
  const k = w.areaAt(x, z);
  if (k < 0) return { wet: false, surface: WATER, depth: 0, flow: [0, 0], kind: null };
  return { wet: true, surface: WATER, depth: w.depth(x, z), flow: w.flow(x, z), kind: w.areas[k].kind };
}

// the ghat nearest a point, with its distance from the berth or the landing.
export function nearestGhat(x, z) {
  let best = null,
    distance = Infinity;
  for (const g of ghats) {
    const d = Math.min(Math.hypot(g.berth[0] - x, g.berth[1] - z), Math.hypot(g.landing[0] - x, g.landing[1] - z));
    if (d < distance) {
      best = g;
      distance = d;
    }
  }
  return { ghat: best, distance };
}
