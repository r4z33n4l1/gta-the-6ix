import { place } from "./location.js";
import { spatialGrid } from "./spatial.js";

const range = 100;
// physics.rs uses three circles of radius 0.98 m at 1.26 m intervals.
// the extra clearance covers the gaps between them and coordinate rounding.
const radius = 1.2;
const axle = 1.26;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const square = (x, z) => x * x + z * z;

function touches(poly, x, z) {
  let inside = false;
  let [a, b] = poly.at(-1);
  for (const [u, v] of poly) {
    const dx = u - a,
      dz = v - b;
    const t = clamp(((x - a) * dx + (z - b) * dz) / (square(dx, dz) || 1), 0, 1);
    if (square(x - a - t * dx, z - b - t * dz) <= radius ** 2) return true;
    const crosses = (b <= z && v > z) || (v <= z && b > z);
    if (crosses && x < a + (dx * (z - b)) / dz) inside = !inside;
    a = u;
    b = v;
  }
  return inside;
}

// wildlife and map arrivals both need clear ground outside the same footprints.
const clearances = new WeakMap();
export function districtClearance(district) {
  if (clearances.has(district)) return clearances.get(district);
  const { bounds, buildings = [], water = [], obstacles = [], props = [] } = district;
  const grid = spatialGrid(24);
  const [north, east, south, west] = bounds;
  for (const poly of [...buildings, ...water]) {
    if (poly.length < 3) continue;
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const [x, z] of poly) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    grid.add(x0 - radius, z0 - radius, x1 + radius, z1 + radius, { poly, x0, z0, x1, z1 });
  }
  function circle(x, z, r) {
    const d = radius + r;
    grid.add(x - d, z - d, x + d, z + d, { x, z, r2: d * d });
  }
  // parked cars are already represented by three obstacle circles each.
  for (const [x, z, r] of obstacles) circle(x, z, r);
  for (const { x, z } of props) circle(x, z, 0.2);
  function clear(x, z) {
    if (x < north + radius || z < east + radius || x > south - radius || z > west - radius) return false;
    for (const b of grid.at(x, z)) {
      if (!b.poly) {
        if (square(x - b.x, z - b.z) <= b.r2) return false;
      } else if (
        x >= b.x0 - radius &&
        z >= b.z0 - radius &&
        x <= b.x1 + radius &&
        z <= b.z1 + radius &&
        touches(b.poly, x, z)
      )
        return false;
    }
    return true;
  }
  clearances.set(district, clear);
  return clear;
}

function segment([x, z], [u, v]) {
  const length = Math.hypot(u - x, v - z);
  if (length < 0.04) return;
  return { x, z, dx: (u - x) / length, dz: (v - z) / length, length };
}

function along(e, x, z) {
  return clamp((x - e.x) * e.dx + (z - e.z) * e.dz, 0, e.length);
}

function distance2(e, x, z) {
  const s = along(e, x, z);
  return square(x - e.x - s * e.dx, z - e.z - s * e.dz);
}

// the gardiner is a separate collision surface over lake shore. only select
// the elevated deck on a direct hit, then keep both axles inside the ramps.
function highwayArrival(lanes, x, z) {
  let best;
  for (const [index, lane] of lanes.entries()) {
    for (let i = 1; i < lane.length; i++) {
      const a = lane[i - 1],
        b = lane[i],
        e = segment(a, b);
      if (!e) continue;
      const projection = along(e, x, z);
      const halfWidth = a[3] + ((b[3] - a[3]) * projection) / e.length;
      if (distance2(e, x, z) > halfWidth ** 2) continue;
      const s = clamp(projection, i === 1 ? 3.1 : 0, e.length - (i === lane.length - 1 ? 3.1 : 0));
      const u = e.x + s * e.dx,
        v = e.z + s * e.dz;
      const distance = Math.hypot(u - x, v - z);
      if (!best || distance < best.distance)
        best = {
          x: u,
          z: v,
          heading: Math.atan2(e.dx, -e.dz),
          distance,
          name: index ? "Gardiner W" : "Gardiner E",
          highway: index + 1,
        };
    }
  }
  return best;
}

export function districtArrivals(district, carriageways = []) {
  const [north, east, south, west] = district.bounds;
  const clear = districtClearance(district);
  const streets = spatialGrid(32);
  for (const road of district.roads) {
    const { width, one, points } = road;
    if (!(width >= 2 * radius)) continue;
    const lanes = one ? Math.max(1, Math.floor(width / 3.2)) : width > 13 ? 4 : 2;
    for (let i = 1; i < points.length; i++) {
      const e = segment(points[i - 1], points[i]);
      if (!e) continue;
      const [u, v] = points[i],
        pad = width / 2 + 3;
      streets.add(
        Math.min(e.x, u) - pad,
        Math.min(e.z, v) - pad,
        Math.max(e.x, u) + pad,
        Math.max(e.z, v) + pad,
        { ...e, road, lanes },
      );
    }
  }
  function paved(x, z) {
    return streets.at(x, z).some((e) => distance2(e, x, z) <= (e.road.width / 2 - 1) ** 2);
  }
  function crossing(edge, x, z) {
    return streets
      .at(x, z)
      .some(
        (e) =>
          e.road !== edge.road &&
          Math.abs(edge.dx * e.dx + edge.dz * e.dz) < 0.85 &&
          distance2(e, x, z) < (e.road.width / 2 + 3) ** 2,
      );
  }
  return ({ x, z }) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    if (x < north - range || x > south + range || z < east - range || z > west + range) return null;
    const elevated = highwayArrival(carriageways, x, z);
    if (elevated) return elevated;
    let best = null,
      score = Infinity;
    const edges = new Set(streets.overlap(x - range, z - range, x + range, z + range));
    for (const edge of edges) {
      const { road, dx, dz, length, lanes } = edge;
      const { width, one, name } = road;
      const center = along(edge, x, z);
      if (distance2(edge, x, z) > range ** 2) continue;
      for (let lane = 0; lane < lanes; lane++) {
        // positive offsets point right, looking in digitized road order.
        const side = clamp(((lane + 0.5) / lanes - 0.5) * width, radius - width / 2, width / 2 - radius);
        // two-way lanes face the way their side of the road travels. dhaka keeps left.
        const keep = place.key === "dhaka-drive" ? -1 : 1;
        const sign = !one && side * keep < 0 ? -1 : 1;
        const fx = dx * sign,
          fz = dz * sign;
        const a = edge.x - side * dz,
          b = edge.z + side * dx;
        // try the exact projection first, then work outward in both directions
        // around parked cars and intersections. later samples only get farther.
        for (let step = 0; step <= range; step += 2) {
          if (step > score || (step > center && step > length - center)) break;
          for (const offset of step ? [-step, step] : [0]) {
            const s = center + offset;
            if (s < 0 || s > length) continue;
            const u = a + s * dx,
              v = b + s * dz;
            const distance = Math.hypot(u - x, v - z);
            if (distance > range || distance >= score) continue;
            if (!paved(u + fx * 4, v + fz * 4)) continue;
            // require room for the body and the first 2.5 m of travel. prefer
            // extra room to accelerate and a position outside the junction.
            let free = -1;
            while (free <= 8 && clear(u + fx * axle * free, v + fz * axle * free)) free++;
            if (free < 4) continue;
            const cost = distance + (9 - free) * 2 + (crossing(edge, u, v) ? 16 : 0);
            if (cost >= score) continue;
            score = cost;
            best = { x: u, z: v, heading: Math.atan2(fx, -fz), name: name || "Local road", distance };
          }
        }
      }
    }
    return best;
  };
}
