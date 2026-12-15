// the water a noka floats on: nokaWorld(), the exact numbers its collisions
// (and noka.rs) are tested against, and the ghats. depth and current come from
// dhaka's shared water query (water-physics.js), re-exported here.
import { water, lines, scenery } from "./water-routes.js";
import { banani, bridges, walls, piers, flow, ghats } from "./noka-waters.js";
import { createWaters } from "./noka-physics.js";
import { waterAt } from "./water-physics.js";

export { ghats, waterAt };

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
