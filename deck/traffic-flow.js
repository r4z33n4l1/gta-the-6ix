// x points south and z points west. distances and speeds are in metres and seconds.
import { place } from "./location.js";
import { spatialGrid } from "./spatial.js";
import { randomStream } from "./surfaces.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const square = (a, b) => a * a + b * b;
const dot = (a, b) => a.dx * b.dx + a.dz * b.dz;
const tramStreet =
  /^(Queen Street|King Street|Dundas Street|College Street|Carlton Street|Bathurst Street|Spadina Avenue|Church Street|Broadview Avenue|Queens Quay)/;
const axis = (dx, dz) => (Math.abs(dx - 0.3 * dz) > Math.abs(dz + 0.3 * dx) ? 0 : 24);
// bangladesh drives on the left. read the city at call time so one test run can compare both.
export const drivesLeft = () => place.key === "dhaka-drive";
// dhaka packs its lanes: slower free speeds, shorter gaps and a tighter spawn ring
// keep the visible street full without asking the renderer for more instances.
const pace = () =>
  drivesLeft()
    ? { fill: 0.96, ring: 185, spacing: 8.5, gap: 2.2, free: [5.4, 3.6], wide: 10.5, narrow: 7 }
    : { fill: 0.77, ring: 245, spacing: 13, gap: 3.25, free: [8.8, 4.2], wide: 13.5, narrow: 9 };
// rickshaws and cngs also work dhaka's narrow two-way lanes, which toronto's cars skip.
const narrowest = () => (drivesLeft() ? 3.8 : 6);

export function demand(sites) {
  if (place.activityAt) return (_x, _z, hour) => place.activityAt(hour).traffic;
  const grid = spatialGrid(130);
  for (const site of sites) {
    const [x, z] = site;
    grid.add(x - 190, z - 190, x + 190, z + 190, site);
  }
  return (x, z, hour) => {
    // blend hourly observations, receding to an ordinary street between surveys.
    // overnight volumes and transitions between survey windows are estimates.
    const am = Math.max(0, 1 - Math.abs(hour - 8.25) / 2);
    const pm = Math.max(0, 1 - Math.abs(hour - 17) / 2.7);
    let total = 0,
      influence = 0;
    for (const [a, b, year, rate, morning, evening] of grid.at(x, z)) {
      const d = square(x - a, z - b) / (190 * 190);
      if (d > 1) continue;
      const weight = (1 - d) ** 3 / (1 + 14 * d);
      const volume = rate + (morning - rate) * am + (evening - rate) * pm;
      total +=
        weight *
        clamp((year - 2007) / 12, 0.25, 1) *
        clamp(Math.log2((volume + 120) / 1000) * 0.43, -0.54, 0.66);
      influence += weight;
    }
    const daytime = clamp(Math.min((hour - 4) / 3, (25 - hour) / 6), 0, 1);
    return (1 + total / Math.max(influence, 0.45)) * (0.26 + 0.74 * daytime);
  };
}

// map the actual rails, including the 501 diversion along one-way adelaide.
function tramLanes(services) {
  const grid = spatialGrid(30);
  for (const { points } of services) {
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1],
        [u, v] = points[i];
      const d = Math.hypot(x - u, z - v);
      if (d > 0.001)
        grid.add(Math.min(x, u) - 12, Math.min(z, v) - 12, Math.max(x, u) + 12, Math.max(z, v) + 12, {
          x,
          z,
          dx: (u - x) / d,
          dz: (v - z) / d,
          d,
        });
    }
  }
  return grid;
}
export function roadNetwork(roads, services = []) {
  const keep = drivesLeft() ? -1 : 1;
  const tracks = tramLanes(services);
  const nodes = new Map(),
    spawns = spatialGrid(64),
    junctions = spatialGrid(30);
  function junction(point) {
    const key = point.join(",");
    let node = nodes.get(key);
    if (!node) {
      node = { x: point[0], z: point[1], out: [], names: new Set() };
      nodes.set(key, node);
    }
    return node;
  }
  for (const road of roads) {
    const { width, one, name } = road;
    // stay in the curb lane of four-lane streets. divided streets already
    // have separate one-way alignments, each with its own centre line.
    const lanes = one ? Math.max(1, Math.round(width / 3.6)) : width > 13 ? 4 : 2;
    let offset = width * (0.5 - 0.5 / lanes);
    if (!one && tramStreet.test(name) && width >= 10.8) offset = Math.max(offset, 4.03);
    const roadPoints = road.points.map(junction);
    for (const node of roadPoints) node.names.add(name);
    function link(from, to) {
      const d = Math.hypot(from.x - to.x, from.z - to.z);
      if (d < 0.04) return;
      const dx = (to.x - from.x) / d,
        dz = (to.z - from.z) / d;

      const x = (from.x + to.x) / 2,
        z = (from.z + to.z) / 2;
      // use the far lane on one-way streets when rails occupy the right lane.
      let preferred = offset;
      for (const t of tracks.at(x, z)) {
        const u = x - t.x,
          v = z - t.z;
        const along = u * t.dx + v * t.dz;
        if (along < -4 || along > t.d + 4) continue;
        const rail = u * t.dz - v * t.dx;
        if (Math.abs(rail) > width / 2 + 4) continue;
        from.track = to.track = true;
        if (Math.abs(dx * t.dx + dz * t.dz) < 0.87) continue;
        const lane = u * dz - v * dx;
        if (one && Math.abs(lane - offset) < 3 && Math.abs(lane + offset) > 3) preferred = -offset;
        else if (!one && lane > 0 && lane + 2.8 > offset) preferred = Math.min(width / 2 - 1.3, lane + 3);
      }
      // mirror the lane for left-hand traffic. the streetcar rules above only exist in toronto.
      preferred *= keep;
      const edge = { from, to, dx, dz, d, offset: preferred, name, width, one };
      from.out.push(edge);
      if (width < Math.min(5.5, narrowest())) return;
      const count = Math.max(1, Math.round(d / 21));
      for (let i = 0; i < count; i++) {
        const along = (d * (i + 0.5)) / count,
          x = from.x + dx * along - dz * preferred,
          z = from.z + dz * along + dx * preferred;
        spawns.add(x, z, x, z, { x, z, edge, along, weight: Math.min(1, d / 18) * (width > 10 ? 1 : 0.6) });
      }
    }
    for (let i = 1; i < roadPoints.length; i++) {
      link(roadPoints[i - 1], roadPoints[i]);
      if (!one) link(roadPoints[i], roadPoints[i - 1]);
    }
  }
  const phases = new Map();
  for (const p of nodes.values()) {
    if (p.names.size > 1) {
      // divided carriageways have separate nodes but share the same signal controller.
      const key = [...p.names].sort().join("|");
      const close = phases.get(key);
      p.delay =
        close && square(close.x - p.x, close.z - p.z) < 38 ** 2
          ? close.delay
          : (((Math.round(p.x / 38) * 7 + Math.round(p.z / 38) * 11) % 48) + 48) % 48;
      phases.set(key, p);
      junctions.add(p.x - 26, p.z - 26, p.x + 26, p.z + 26, p);
    }
  }
  return { spawns, junctions };
}

// the surveyed roads have irregular spacing. smooth each lane join, respecting
// short turn pockets and one-ways instead of interpolating through building corners.
function exit(edge, random) {
  const choices = edge.to.out;
  let best,
    score = 0;
  for (const next of choices) {
    const cosine = dot(edge, next);
    if (next.to === edge.from || cosine < -0.48 || (!next.one && next.width < narrowest())) continue;
    // cross streetcar corridors straight through, keeping turns off the rails.
    if (cosine < 0.88 && edge.to.track) continue;
    const goStraight = next.name === edge.name && cosine > 0.7;
    const weight = (goStraight ? 7 : cosine > 0.85 ? 3 : 1) * (next.width < 6 ? 0.45 : 1);
    const priority = random() ** (1 / weight);
    if (priority > score) {
      score = priority;
      best = next;
    }
  }
  return best;
}

function route(seed, random) {
  let { edge, x, z, along } = seed;
  let length = 0;
  const spans = [];
  function add(a, b) {
    const d = Math.hypot(a - x, b - z);
    if (d < 0.03) return;
    spans.push({ x, z, dx: (a - x) / d, dz: (b - z) / d, start: length, end: length + d, width: edge.width, one: edge.one });
    length += d;
    x = a;
    z = b;
  }
  function extend() {
    const limit = length + 460;
    while (edge && length < limit) {
      const { to, dx, dz, offset } = edge;
      const next = exit(edge, random);
      const u = to.x - dz * offset,
        v = to.z + dx * offset;
      if (!next) {
        add(u, v);
        edge = null;
        break;
      }
      const a = to.x - next.dz * next.offset,
        b = to.z + next.dx * next.offset;
      const corner = dot(edge, next) < 0.9;
      const back = Math.min(9, (edge.d - along) * 0.46);
      const ahead = Math.min(9, next.d * 0.46);
      const p = u - dx * back,
        q = v - dz * back;
      const r = a + next.dx * ahead,
        s = b + next.dz * ahead;
      add(p, q);
      if (corner || Math.abs(offset - next.offset) > 0.1) {
        for (let i = 1; i < 6; i++) {
          const t = i / 6,
            w = 1 - t;
          add(p * w * w + (u + a) * w * t + r * t * t, q * w * w + (v + b) * w * t + s * t * t);
        }
      }
      add(r, s);
      edge = next;
      along = ahead;
    }
  }
  extend();
  const path = {
    spans,
    get length() {
      return length;
    },
    maintain(progress) {
      if (edge && length - progress < 90) {
        // a driver can accompany one car indefinitely without keeping the previous city blocks.
        const old = spans.findIndex((s) => s.end > progress - 10);
        if (old > 0) spans.splice(0, old);
        extend();
      }
    },
  };
  return path;
}

function point(path, s) {
  const spans = path.spans;
  let i = 0,
    j = spans.length - 1;
  while (i < j) {
    const m = (i + j) >> 1;
    if (spans[m].end < s) i = m + 1;
    else j = m;
  }
  const span = spans[i];
  const d = s - span.start;
  return { x: span.x + span.dx * d, z: span.z + span.dz * d, dx: span.dx, dz: span.dz, width: span.width };
}

function moveTo(car, s) {
  const p = point(car.path, s),
    before = point(car.path, s - 1.45),
    after = point(car.path, s + 1.45);
  car.s = s;
  car.x = p.x;
  car.z = p.z;
  const norm = Math.hypot(after.x - before.x, after.z - before.z) || 1;
  car.dx = (after.x - before.x) / norm;
  car.dz = (after.z - before.z) / norm;
  car.width = p.width;
  // a city fleet may hold a vehicle off the lane centre: positive toward the
  // left kerb, as rickshaws hug it and motorbikes filter along the lane line.
  if (car.lateral) {
    car.x += car.dz * car.lateral;
    car.z -= car.dx * car.lateral;
  }
}

// match a signal to the crossing ahead so opposite approaches share a phase.
// signals offset down a street coordinate their own simulated, staggered cycles.
export function intersections(junctions, heads) {
  const signals = spatialGrid(48);
  for (const head of heads) {
    const { x, z, dx, dz } = head;
    let best = Infinity,
      intersection;
    for (const p of junctions.at(x, z)) {
      const forward = (p.x - x) * dx + (p.z - z) * dz;
      const cross = (p.x - x) * dz - (p.z - z) * dx;
      if (forward < 4 || forward > 19 || Math.abs(cross) > 11) continue;
      const d = square(forward - 10, cross);
      if (d < best) {
        best = d;
        intersection = p;
      }
    }
    head.delay = (intersection?.delay || 0) + axis(dx, dz);
    // the signal is just past the white stop line.
    signals.add(x - 72, z - 72, x + 72, z + 72, head);
  }
  function step(seconds) {
    for (const h of heads) {
      const phase = (h.delay + seconds) % 48;
      h.color = phase < 19 ? "green" : phase < 22 ? "amber" : "red";
    }
  }
  step(0);
  function signal(x, z, dx, dz) {
    let distance = Infinity;
    for (const h of signals.at(x, z)) {
      if (h.color === "green" || h.dx * dx + h.dz * dz < 0.8) continue;
      const u = h.x - x,
        v = h.z - z;
      if (Math.abs(u * dz - v * dx) > 8.9) continue;
      const along = u * dx + v * dz - 2.23;
      if (along >= -0.35 && along < distance && along < 65) distance = Math.max(0, along);
    }
    return distance;
  }
  return { signal, step };
}

function overlap(a, b) {
  // Use oriented footprints when a bus or three-wheeler joins a queue.
  if (a.halfLength || b.halfLength) {
    const lengthA = a.halfLength ?? 2.26, widthA = a.halfWidth ?? 1.02;
    const lengthB = b.halfLength ?? 2.26, widthB = b.halfWidth ?? 1.02;
    const x = a.x - b.x, z = a.z - b.z;
    const cos = Math.abs(dot(a, b)), sin = Math.abs(a.dx * b.dz - b.dx * a.dz);
    return Math.abs(x * a.dx + z * a.dz) < lengthA + lengthB * cos + widthB * sin &&
      Math.abs(x * a.dz - z * a.dx) < widthA + lengthB * sin + widthB * cos &&
      Math.abs(x * b.dx + z * b.dz) < lengthB + lengthA * cos + widthA * sin &&
      Math.abs(x * b.dz - z * b.dx) < widthB + lengthA * sin + widthA * cos;
  }
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      if (
        square(a.x - b.x + 1.24 * (a.dx * i - b.dx * j), a.z - b.z + 1.24 * (a.dz * i - b.dz * j)) <
        2.04 ** 2
      )
        return true;
    }
  return false;
}

function progress(car, dt, others, people, trams, driver, signal) {
  car.path.maintain(car.s);
  const turn = point(car.path, car.s + 10);
  const bend = car.dx * turn.dz - car.dz * turn.dx;
  car.indicator = Math.abs(bend) > 0.53 ? Math.sign(bend) : 0;
  const cruise = Math.min(car.free, car.width < 9 ? car.narrow : car.wide);
  let desired = cruise * Math.max(0.38, 1 - (1 - dot(car, turn)) * 0.82);
  let limit = Infinity;
  function brake(distance, speed = 0) {
    const d = Math.max(0, distance);
    desired = Math.min(desired, Math.sqrt(speed * speed + 6 * d));
    limit = Math.min(limit, d + speed * dt);
  }
  const { x, z, dx, dz } = car;
  const nose = car.halfLength ?? 2.3;
  const stop = signal(x + nose * dx, z + nose * dz, dx, dz);
  if (stop !== Infinity) brake(stop);
  function obstacle(a, b, radius, speed = 0, space = 0) {
    const u = a - x,
      v = b - z;
    const d = u * dx + v * dz;
    if (d < 0 || d > 39) return;
    let cross = Math.abs(u * dz - v * dx);
    if (d > 5 && cross < 11) {
      const ahead = point(car.path, car.s + d),
        side = car.lateral ?? 0;
      cross = Math.hypot(a - ahead.x - ahead.dz * side, b - ahead.z + ahead.dx * side);
    }
    if (cross > radius + (car.halfWidth ?? 0.98)) return;
    brake(d - radius - (car.halfLength ? car.halfLength + 0.7 : car.gap) - space - Math.min(6, car.speed * 0.45), Math.max(0, speed));
  }
  if (driver) {
    if (driver.walking) obstacle(driver.x, driver.z, 0.44);
    const sx = Math.sin(driver.carHeading),
      sz = -Math.cos(driver.carHeading);
    for (let i = -1; i <= 1; i++)
      obstacle(
        driver.carX + sx * i * 1.2,
        driver.carZ + sz * i * 1.2,
        1,
        (driver.walking ? 0 : driver.speed) * (sx * dx + sz * dz),
        i === -1 ? 3.5 : 0,
      );
  }
  for (const walker of people) {
    if (walker.y > 0.1 && !walker.path?.crossing) continue;
    obstacle(walker.x, walker.z, 0.44);
    if (walker.moving)
      obstacle(walker.x + Math.sin(walker.yaw) * 1.4, walker.z + Math.cos(walker.yaw) * 1.4, 0.44);
  }
  for (const t of trams) {
    // yield to the entire car, including bellows and its swept path on bends.
    const u = t.x - x,
      v = t.z - z;
    const distance = square(u, v);
    if (distance > 50 * 50) continue;

    const facing = (t.dx || 0) * dx + (t.dz || 0) * dz;
    const d = u * dx + v * dz,
      left = u * dz - v * dx;
    if (distance < 25 && d > 0 && Math.abs(left) < 2.63) brake(d - Math.sqrt(2.63 ** 2 - left ** 2) - 1.24);
    // passengers may cross the curb lane. wait behind the rear of a stopped
    // streetcar on our left, even if its rails do not enter our own lane.
    if ((t.dwelling || t.doors > 0) && facing > 0.75 && left > 0 && left < 7.8 && d >= 0) brake(d - 5.2);
    // wait before both rails when the opposing track is occupied.
    obstacle(t.x, t.z, t.radius || 1.45, (t.speed || 0) * facing, Math.abs(facing) < 0.82 ? 4.5 : 0);

    // clear the junction if already committed. otherwise leave room for bends.
    if (t.predicted) {
      for (const p of t.predicted) {
        const a = p.x - x,
          b = p.z - z;
        const d = a * dx + b * dz;
        if (d > 5 && d < 38 && Math.abs(a * dz - b * dx) < 3.1) {
          brake(d - 8.5);
          break;
        }
      }
    } else if (t.front !== false && Math.abs(facing) < 0.82) {
      const cross = dx * t.dz - dz * t.dx;
      const roadDistance = (u * t.dz - v * t.dx) / cross;
      const trackDistance = left / cross;
      if (
        roadDistance > 7.25 &&
        roadDistance < 34 &&
        trackDistance > 0 &&
        trackDistance < Math.max(32, (t.speed || 0) * (roadDistance / Math.max(4, car.speed) + 2))
      )
        brake(roadDistance - 8.5);
    }
  }
  for (const other of others) {
    if (other === car) continue;
    const u = other.x - x,
      v = other.z - z;
    if (square(u, v) > 40 ** 2) continue;
    const same = dot(car, other);
    if (same > 0.65) {
      const radius = other.halfWidth ?? 1.03;
      const tail = other.halfLength ? Math.max(0, other.halfLength - radius) : 1.1;
      obstacle(other.x, other.z, other.halfWidth ?? 1.2, other.speed * same);
      obstacle(other.x - other.dx * tail, other.z - other.dz * tail, radius, other.speed * same);
    } else if (same > -0.78) {
      // unmarked intersections: yield to earlier arrivals, with a stable tie break.
      const cross = dx * other.dz - dz * other.dx;
      const a = (u * other.dz - v * other.dx) / cross,
        b = (u * dz - v * dx) / cross;
      if (a > 0 && a < 29 && b > -3 && b < 24) {
        const t1 = a / Math.max(3, car.speed),
          t2 = b / Math.max(3, other.speed);
        if (t2 < t1 - 0.45 || (Math.abs(t1 - t2) <= 0.45 && other.id < car.id)) brake(a - 5.9);
      }
      obstacle(other.x, other.z, 2.1);
    }
  }
  const acceleration = clamp((desired - car.speed) * 2.6, -6.8, 2.45);
  car.braking = acceleration < -0.7 || car.speed < 0.4;
  car.speed = Math.max(0, car.speed + dt * acceleration);
  if (car.speed * dt > limit) car.speed = limit / dt;

  const previous = car.s;
  moveTo(car, previous + car.speed * dt);
  // reserve the actual swept lane at tight merges. a neighbouring vehicle
  // may have entered it since the previous frame, while still on another road.
  for (const other of others) {
    if (car === other || square(car.x - other.x, car.z - other.z) > (car.halfLength || other.halfLength ? 100 : 25)) continue;
    const u = car.x - other.x,
      v = car.z - other.z;
    // a vehicle with its own footprint checks every neighbour: a long bus
    // beside it at a merge can overlap while its centre is behind.
    if (!car.halfLength && u * car.dx + v * car.dz > 0) continue;
    if (overlap(car, other)) {
      moveTo(car, previous);
      // one already tangled before this step may still drive itself clear.
      if (car.halfLength && overlap(car, other)) {
        moveTo(car, previous + car.speed * dt);
        continue;
      }
      car.speed = 0;
      car.braking = true;
      break;
    }
  }
  car.still = car.speed < 0.15 ? car.still + dt : 0;
}

// vehicles bucketed by 40 m cells. the 3 x 3 block around a vehicle holds
// everyone within the 40 m that progress() looks at.
function neighbours(fleet) {
  const cells = new Map();
  const key = (i, j) => i * 65536 + j;
  for (const car of fleet) {
    const k = key(Math.floor(car.x / 40), Math.floor(car.z / 40));
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(car);
  }
  const out = [];
  return (car) => {
    out.length = 0;
    const i = Math.floor(car.x / 40),
      j = Math.floor(car.z / 40);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++) {
        const list = cells.get(key(a, b));
        if (list) for (const other of list) out.push(other);
      }
    return out;
  };
}

// walkers a vehicle might yield to, bucketed by 45 m cells. progress() looks
// 39 m ahead and up to 11 m beside a bending path, plus a walker's next step,
// so the 3 x 3 block around a vehicle holds every walker it could brake for.
// those above the road and not crossing it are left out, as progress() does.
export function pedestriansNear(people) {
  const cells = new Map();
  const key = (i, j) => i * 65536 + j;
  for (const walker of people) {
    if (walker.y > 0.1 && !walker.path?.crossing) continue;
    const k = key(Math.floor(walker.x / 45), Math.floor(walker.z / 45));
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(walker);
  }
  const out = [];
  return (car) => {
    out.length = 0;
    const i = Math.floor(car.x / 45),
      j = Math.floor(car.z / 45);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++) {
        const list = cells.get(key(a, b));
        if (list) for (const walker of list) out.push(walker);
      }
    return out;
  };
}

export function trafficFlow(roads, sites, heads = [], capacity = 32, services = [], assign) {
  const { spawns, junctions } = roadNetwork(roads, services);
  const activity = demand(sites);
  const lights = intersections(junctions, heads);
  const random = randomStream(9181521);
  const style = pace();
  const fleet = [],
    obstacles = [];
  let seconds = 0,
    previous = -1,
    nextID = 0,
    lastX = Infinity,
    lastZ = Infinity;
  function populate(focus, driver, hour, fresh, trams) {
    const { x, z } = focus;
    const demandHere = activity(x, z, hour);
    const target = place.trafficTarget
      ? place.trafficTarget(capacity, demandHere)
      : Math.round(capacity * Math.min(1, style.fill * demandHere));
    // after a time jump, retire distant traffic first. nearby drivers finish the block.
    if (fleet.length > target) {
      for (let i = fleet.length - 1; i >= 0 && fleet.length > target; i--) {
        if (square(fleet[i].x - x, fleet[i].z - z) > 130 ** 2) fleet.splice(i, 1);
      }
    }
    if (fleet.length >= target) return;
    const candidates = [];
    const ring = style.ring;
    for (const p of spawns.overlap(x - ring, z - ring, x + ring, z + ring)) {
      const ax = x - p.x,
        az = z - p.z,
        d2 = square(ax, az);
      if (d2 > ring ** 2 || d2 < (fresh ? 26 : 143) ** 2) continue;
      if (!fresh && p.edge.dx * ax + p.edge.dz * az < 40) continue;
      if (random() > Math.sqrt(p.weight)) continue;
      candidates.push({
        seed: p,
        score:
          ((0.35 + random()) * Math.sqrt(activity(p.x, p.z, hour)) * (0.7 + 0.3 * p.weight)) /
          (1 + d2 / (fresh ? 4200 : 34000)),
      });
    }
    candidates.sort((a, b) => b.score - a.score);
    for (const { seed } of candidates) {
      if (fleet.length >= target) break;
      const { x, z, edge, along } = seed;
      if ((edge.to.names.size > 1 && edge.d - along < 12) || (edge.from.names.size > 1 && along < 11))
        continue;
      if (fleet.some((o) => square(o.x - x, o.z - z) < style.spacing ** 2)) continue;
      // leave space for full-length trams at the first junction after a station.
      if (
        trams.some((t) => {
          const u = x - t.x,
            v = z - t.z;
          if (square(u, v) < 36) return true;
          const forward = u * t.dx + v * t.dz;
          return forward > 0 && forward < 55 && Math.abs(u * t.dz - v * t.dx) < 9;
        })
      )
        continue;
      if (driver && square(driver.x - x, driver.z - z) < 15 ** 2) continue;
      const path = route(seed, random);
      if (path.length < 190) continue;
      const free = style.free[0] + style.free[1] * random();
      const car = {
        id: nextID++,
        path,
        free,
        speed: 0,
        still: 0,
        style: Math.floor(random() * 24),
        gap: style.gap,
        wide: style.wide,
        narrow: style.narrow,
      };
      assign?.(car);
      moveTo(car, 0);
      if (assign && fleet.some((other) => overlap(car, other))) continue;
      car.speed = Math.min(car.free * 0.72, Math.sqrt(lights.signal(x, z, car.dx, car.dz) * 4));
      fleet.push(car);
    }
  }

  function update(pose, dt, flight, hour = 15, people = [], trams = []) {
    seconds += dt;
    lights.step(seconds);
    obstacles.length = 0;
    const focus = flight || pose,
      driver = flight || pose.spectating || pose.roadY != null ? null : pose;
    const fresh = square(focus.x - lastX, focus.z - lastZ) > 120 ** 2;
    lastX = focus.x;
    lastZ = focus.z;

    if (fresh) fleet.length = 0;
    // sample the upcoming track once per tram and frame for all approaching cars.
    for (const t of trams)
      if (t.front && t.sample) {
        t.predicted = [];
        for (let k = 3; k <= Math.max(34, t.speed * 4.2); k += 3) t.predicted.push(t.sample(15.1 + k));
      }
    for (let i = fleet.length - 1; i >= 0; i--) {
      const c = fleet[i],
        d = square(c.x - lastX, c.z - lastZ);
      if (d > 267 ** 2 || c.path.length - c.s < 5 || (c.still > 50 && d > 105 ** 2)) fleet.splice(i, 1);
    }
    if (fresh || seconds - previous > 0.7) {
      populate(focus, driver, hour, fresh, trams);
      previous = seconds;
    }
    // a dense street only compares each vehicle with those in nearby cells.
    const near = fleet.length > 64 && dt > 0 ? neighbours(fleet) : null;
    const walkers = people.length > 64 && dt > 0 ? pedestriansNear(people) : null;
    for (const car of fleet) {
      if (dt > 0)
        progress(car, dt, near ? near(car) : fleet, walkers ? walkers(car) : people, trams, driver, lights.signal);
      for (const end of [-1, 1])
        obstacles.push({
          x: car.x + end * car.dx,
          z: car.z + end * car.dz,
          radius: 1.13,
          speed: car.speed,
          dx: car.dx,
          dz: car.dz,
        });
    }
    return fleet;
  }
  return { update, signal: lights.signal, obstacles };
}
