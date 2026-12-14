// the dhaka boat network: the openstreetmap lines with the hatirjheel bridges
// they pass under, and the fleet that sails them. no rendering and no dom, so
// the tests in scene/dhaka read exactly what the game runs.
import { sites, bridgeSoffit, roadDeckAt } from "./landmarks.js";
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


// where a rider steps ashore at a jetty, and where their car parks: on foot at
// the kerb of the nearest drivable street, facing along it. rust's disembark
// parks the car 2.2 m to the walker's side, (cos h, sin h), so the heading
// turns that side into the street: the car stands in the kerb lane, never on
// the pontoon, the gangway or the pavement. roads are the district's
// ({ width, points: [[x, z], ...] }, world metres); a jetty beyond them keeps
// its surveyed landing, which water/collect.py set on the regional street.
export const CAR_SIDE = 2.2;
export function kerbArrival(jetty, roads = []) {
  const [lx, lz] = jetty.landing;
  let best = null;
  for (const road of roads) {
    const pts = road.points;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1],
        [bx, bz] = pts[i];
      if (Math.min(ax, bx) > lx + 40 || Math.max(ax, bx) < lx - 40 || Math.min(az, bz) > lz + 40 || Math.max(az, bz) < lz - 40) continue;
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const t = Math.max(0, Math.min(1, ((lx - ax) * (bx - ax) + (lz - az) * (bz - az)) / (l * l)));
      const px = ax + (bx - ax) * t,
        pz = az + (bz - az) * t;
      const d = Math.hypot(lx - px, lz - pz);
      // a street over the water is a raised deck, not a place to park.
      if (d > 25 || (best && d >= best.d) || roadDeckAt(px, pz)) continue;
      best = { d, px, pz, tx: (bx - ax) / l, tz: (bz - az) / l, half: road.width / 2 };
    }
  }
  if (!best) return jetty.landing;
  const { px, pz, tx, tz, half } = best;
  // across the street, from its centre toward the surveyed landing's kerb.
  let ux = -tz,
    uz = tx;
  if ((lx - px) * ux + (lz - pz) * uz < 0) [ux, uz] = [-ux, -uz];
  // the car's centre 1.1 m inside the kerb; the walker on the pavement beyond it.
  const out = Math.max(0, half - 1.1) + CAR_SIDE;
  const x = px + ux * out,
    z = pz + uz * out;
  const heading = Math.atan2(-uz, -ux);
  return [Math.round(x * 100) / 100, Math.round(z * 100) / 100, Math.round(heading * 1e4) / 1e4];
}
