// the dhaka boat network: the openstreetmap lines with the hatirjheel bridges
// they pass under, and the fleet that sails them. no rendering and no dom, so
// the tests in scene/dhaka read exactly what the game runs.
import { sites, bridgeSoffit } from "./landmarks.js";
import { jetties, lines as routes, scenery as sceneryRoutes } from "./water-routes.js";
import { crossings, waterLine, waterService } from "./water-service.js";

// lines with their bridges and the fleet that sails them.
export function waterNetwork() {
  const make = (spec) =>
    waterLine(spec, jetties, crossings(spec.points, sites, bridgeSoffit, spec.kind));
  const lines = routes.map(make);
  const scenery = sceneryRoutes.map((spec) => ({ ...make({ color: "#2e6b4f", ...spec, stops: [] }), scenery: true }));
  return { lines, scenery, service: waterService(lines, scenery) };
}

// the closest jetty to a point, with its distance.
export function nearestJetty(x, z) {
  let best = null,
    distance = Infinity;
  for (const j of jetties) {
    const d = Math.min(Math.hypot(j.berth[0] - x, j.berth[1] - z), Math.hypot(j.landing[0] - x, j.landing[1] - z));
    if (d < distance) {
      best = j;
      distance = d;
    }
  }
  return { jetty: best, distance };
}

// how close a person on foot or a stopped car must be to board.
export const BOARDING = 110;

