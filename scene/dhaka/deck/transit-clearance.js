import { line6 } from "./metro-line.js";
import { decks, lanes } from "./expressway-decks.js";

// the regional buildings are oriented boxes that only approximate their
// outlines, and some stand where mrt line 6 and the expressway run. drop the
// boxes that would cut through the viaduct, a station or a deck
// (place.customBuilding in roads.js).

const CELL = 60;
const cells = new Map();
const key = (x, z) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
function add(points, clearance) {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i];
    const reach = clearance + 40;
    for (let x = Math.floor((Math.min(ax, bx) - reach) / CELL); x <= Math.floor((Math.max(ax, bx) + reach) / CELL); x++)
      for (let z = Math.floor((Math.min(az, bz) - reach) / CELL); z <= Math.floor((Math.max(az, bz) + reach) / CELL); z++) {
        const k = x * 65536 + z;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push([ax, az, bx, bz, clearance]);
      }
  }
}

// line 6, widened through each station.
add(line6.path, 7.5);
const spans = [0];
for (let i = 1; i < line6.path.length; i++)
  spans.push(spans[i - 1] + Math.hypot(line6.path[i][0] - line6.path[i - 1][0], line6.path[i][1] - line6.path[i - 1][1]));
for (const st of line6.stations) {
  const run = line6.path.filter((_, i) => Math.abs(spans[i] - st.s) < 100);
  if (run.length > 1) add(run, 20);
}
for (const lane of lanes) if (lane.kind === "expressway") add(lane.line, 7);
for (const deck of decks) add(deck.points, deck.w / 2 + 2);

export function clearsTransit(building) {
  const [x, z, w = 0, d = 0] = building;
  const half = Math.min(w, d) / 2;
  for (const [ax, az, bx, bz, clearance] of cells.get(key(x, z)) ?? []) {
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
    if (Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) < clearance + half) return true;
  }
  return false;
}
