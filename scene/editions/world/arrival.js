// orient a fast-travel arrival along connected pavement in front of the car.
// atlas pins and navigation destinations stay on their original road nodes.
const radius = 90;
const horizon = 64;
const halfCar = 1.25;

function nearby(data, index, place, blocksOnly = false) {
  const outgoing = new Map(),
    blocks = [],
    seen = new Set();
  const i = Math.floor(place.x / 560),
    j = Math.floor(place.z / 560);
  for (let a = i - 1; a <= i + 1; a++)
    for (let b = j - 1; b <= j + 1; b++) {
      const chunk = index.chunks.get(a * 4096 + b);
      if (!chunk) continue;
      for (const [x, z, w, d, , angle] of chunk.homes ? chunk.blocks.concat(chunk.homes) : chunk.blocks) {
        if (Math.hypot(place.x - x, place.z - z) > radius + horizon + Math.hypot(w, d) / 2 + 5) continue;
        blocks.push({
          x,
          z,
          hw: w / 2 + halfCar,
          hd: d / 2 + halfCar,
          c: Math.cos(angle),
          s: Math.sin(angle),
        });
      }
      if (blocksOnly) continue;
      const refs = chunk.refs;
      for (let q = 0; q < refs.length; q += 2) {
        const r = refs[q],
          k = refs[q + 1],
          id = r + ":" + k;
        if (seen.has(id)) continue;
        seen.add(id);
        const [name, width, layer, one, p] = data.roads[r];
        if (width < 3 || layer < 0) continue;
        const x = p[k],
          z = p[k + 1],
          u = p[k + 2],
          v = p[k + 3];
        const range = radius + horizon + width / 2;
        if (
          place.x < Math.min(x, u) - range ||
          place.x > Math.max(x, u) + range ||
          place.z < Math.min(z, v) - range ||
          place.z > Math.max(z, v) + range
        )
          continue;
        const length = Math.hypot(u - x, v - z);
        if (!length) continue;
        function edge(x, z, u, v, reverse) {
          const start = x + "," + z;
          if (!outgoing.has(start)) outgoing.set(start, []);
          outgoing.get(start).push({
            r,
            k,
            name,
            width,
            layer,
            one,
            reverse,
            x,
            z,
            u,
            v,
            length,
            dx: (u - x) / length,
            dz: (v - z) / length,
            end: u + "," + v,
          });
        }
        edge(x, z, u, v, false);
        if (!one) edge(u, v, x, z, true);
      }
    }
  return { outgoing, blocks };
}

// intersect the path with the two slabs of each oriented building footprint.
// leave room for the rear bumper and the chase camera as well.
function clearance(blocks, x, z, dx, dz, limit) {
  for (const b of blocks) {
    const a = x - b.x,
      d = z - b.z;
    const u = a * b.c + d * b.s,
      v = d * b.c - a * b.s;
    const du = dx * b.c + dz * b.s || 1e-12,
      dv = dz * b.c - dx * b.s || 1e-12;
    const x1 = (-b.hw - u) / du,
      x2 = (b.hw - u) / du,
      z1 = (-b.hd - v) / dv,
      z2 = (b.hd - v) / dv;
    const from = Math.max(-6, Math.min(x1, x2), Math.min(z1, z2));
    const to = Math.min(limit, Math.max(x1, x2), Math.max(z1, z2));
    if (from <= to) limit = from;
  }
  return limit;
}

// at a junction only follow an actual outgoing way, never a nearby parallel
// street or a crossing bridge. lateral error is linear on each straight piece.
function straight(outgoing, edge, x, z) {
  const { dx, dz } = edge;
  let along = 0;
  while (edge) {
    const end = (edge.u - x) * dx + (edge.v - z) * dz;
    if (end <= along) break;
    const side = (edge.u - x) * dz - (edge.v - z) * dx;
    const start = (edge.x - x) * dz - (edge.z - z) * dx;
    const room = edge.width / 2 - halfCar;
    if (Math.abs(side) > room) {
      const fraction = (Math.sign(side) * room - start) / (side - start);
      return Math.min(horizon, along + (end - along) * Math.max(0, fraction));
    }
    along = end;
    if (along >= horizon) return horizon;
    let next,
      best = 0.9;
    for (const candidate of outgoing.get(edge.end) ?? []) {
      const dot = candidate.dx * dx + candidate.dz * dz;
      if (dot > best && Math.abs(side) < candidate.width / 2 - halfCar) {
        next = candidate;
        best = dot;
      }
    }
    edge = next;
  }
  return along;
}

// keep is 1 for right-hand traffic and -1 where cars keep left, as in dhaka.
export function driveArrival(data, index, place, keep = 1) {
  const { outgoing, blocks } = nearby(data, index, place);
  let best = Infinity,
    result = place;
  for (const list of outgoing.values())
    for (const edge of list) {
      const { r, k, name, layer, width, dx, dz, length, one } = edge;
      if (length < 4) continue;
      const projection = (place.x - edge.x) * dx + (place.z - edge.z) * dz;
      const lane =
        (one && width < 6.6 ? 0 : Math.min(2.25, width * 0.25, width / 2 - halfCar - 0.05)) * keep;
      const nearest = Math.max(3, Math.min(length - 0.5, projection));
      // move back along the same street if its nearest point is near the end.
      for (let s = nearest; ; s = Math.max(3, s - 5)) {
        const x = edge.x + s * dx - lane * dz,
          z = edge.z + s * dz + lane * dx;
        const distance = Math.hypot(x - place.x, z - place.z);
        if (distance > radius || distance >= best) break;
        const paved = straight(outgoing, edge, x, z);
        const clear = clearance(blocks, x, z, dx, dz, paved);
        const score =
          distance +
          (horizon - clear) * 3 +
          (clear < 60 ? radius : 0) +
          Math.max(0, 6 - width) * 2 +
          Math.abs(layer) * 9;
        if (clear >= 5 && score < best) {
          const t = edge.reverse ? 1 - s / length : s / length;
          result = {
            x,
            z,
            heading: Math.atan2(dx, -dz),
            name: name || "Local road",
            r,
            k,
            t,
            width,
            layer,
            rise: index.rise(r, k, t),
            distance,
          };
          best = score;
        }
        if (s === 3 || clear >= horizon) break;
      }
    }
  return result;
}

// a dropped pin selects a particular piece of road, even on a tight curve.
// adjust along that segment for bumper clearance, never across to another road.
export function pinArrival(data, index, point, keep = 1) {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return null;
  const road = index.nearest(point.x, point.z);
  if (!road || !Number.isFinite(road.distance) || road.distance > 120) return null;
  const { r, k } = road;
  const [name, width, layer, one, p] = data.roads[r];
  const vx = p[k + 2] - p[k],
    vz = p[k + 3] - p[k + 1];
  const length = Math.hypot(vx, vz);
  if (!(length > 0) || width < 2 * halfCar) return null;
  const { blocks } = nearby(data, index, road, true);
  const lane = one && width < 6.6 ? 0 : Math.min(2.25, width * 0.25, width / 2 - halfCar);
  const lanes = lane === 0 ? [0] : one ? [lane, -lane, 0] : [lane * keep, 0];
  let best = Infinity,
    result = null;
  for (const sign of one ? [1] : [1, -1]) {
    const dx = (sign * vx) / length,
      dz = (sign * vz) / length;
    const origin = (sign > 0 ? road.t : 1 - road.t) * length;
    const start = Math.min(2.5, length / 2);
    const end = length - Math.min(5, length / 2);
    // prefer the legal lane nearest the click. try the centre if a facade
    // blocks it, or shift a few metres along the same lane to clear the car.
    for (const shift of [0, -3, 3, -6, 6, -9, 9]) {
      const s = Math.max(start, Math.min(end, origin + shift));
      const t = sign > 0 ? s / length : 1 - s / length;
      for (const offset of lanes) {
        const x = p[k] + vx * t - dz * offset;
        const z = p[k + 1] + vz * t + dx * offset;
        const distance = Math.hypot(point.x - x, point.z - z);
        const score = distance + (offset === 0 ? lane * 2 : 0) + Math.max(0, 8 - (length - s));
        if (score >= best || clearance(blocks, x, z, dx, dz, 3) < 3) continue;
        best = score;
        result = {
          x,
          z,
          heading: Math.atan2(dx, -dz),
          name: name || "Local road",
          distance,
          r,
          k,
          t,
          width,
          layer,
          rise: index.rise(r, k, t),
        };
      }
    }
  }
  return result;
}
