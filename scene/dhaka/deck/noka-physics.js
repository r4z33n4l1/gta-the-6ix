// the noka, the wooden country boat you rent at a ghat: rowing, poling and a
// small engine, the water it may float on, and the banks, bridge piers and
// low decks it bumps against. pure and fixed-step: no rendering, no clock and
// no trigonometry in the step, so scene/dhaka/noka.rs repeats it operation for
// operation in f64 and the two agree to the last bit (noka.test.mjs checks the
// golden runs that noka.rs pins).
//
// frames: world metres, x south and z west, as the rest of dhaka. a boat's
// heading is the unit vector (hx, hz) it points along; starboard, its right,
// is (-hz, hx). a positive yaw rate turns it to starboard.

export const NOKA_DT = 1 / 60;
// the surface every boat in dhaka floats on (water-service.js).
export const WATER = -0.12;
export const LENGTH = 9.2;
export const BEAM = 1.7;
// headroom a boat keeps below a bridge's soffit.
export const HEADROOM = 0.15;

// the four nokas a majhi hires out. height is the boat's highest point above
// the water, the upswept stem, with its crew sitting or crouched: the chhoi's
// woven canopy stands tallest. force in newtons; period is the stroke in seconds; arm is how far
// off the centreline the oars or pole bite.
export const VARIANTS = {
  oars: { height: 1.45, force: 300, period: 1.5, arm: 0.8, windage: 1.1, en: "Oars", bn: "বৈঠা" },
  chhoi: { height: 1.85, force: 300, period: 1.5, arm: 0.8, windage: 2.2, en: "Chhoi canopy", bn: "ছই" },
  pole: { height: 1.5, force: 640, period: 2.2, arm: 0.7, windage: 1.2, en: "Lagi pole", bn: "লগি" },
  motor: { height: 1.45, force: 1100, period: 1, arm: 0, windage: 1.2, en: "Shallow engine", bn: "শ্যালো ইঞ্জিন" },
};
export const MASS = 420;
export const INERTIA = (MASS * LENGTH * LENGTH) / 14;
// poling needs the bottom: full grip in under 1.7 m of water, none past 3.2 m.
export const POLE_DEPTH = 3.2;

// hull sample points as [along, across]: stem, stern, the beam amidships and
// the four quarters. a boat is afloat while every one is on open water.
export const HULL = [
  [LENGTH / 2, 0],
  [-LENGTH / 2, 0],
  [0, BEAM / 2],
  [0, -BEAM / 2],
  [LENGTH / 4, BEAM * 0.4],
  [LENGTH / 4, -BEAM * 0.4],
  [-LENGTH / 4, BEAM * 0.4],
  [-LENGTH / 4, -BEAM * 0.4],
];

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// ------------------------------------------------------------------ water

// point in ring, even-odd. ring: [[x, z], ...].
export function inRing(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0],
      zi = ring[i][1],
      xj = ring[j][0],
      zj = ring[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

export function segmentDistance(ax, az, bx, bz, x, z) {
  const dx = bx - ax,
    dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
  const ex = x - (ax + dx * t),
    ez = z - (az + dz * t);
  return Math.sqrt(ex * ex + ez * ez);
}

function bounds(points, grow = 0) {
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const [x, z] of points) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return [x0 - grow, z0 - grow, x1 + grow, z1 + grow];
}
const within = (b, x, z) => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3];

// the waters a noka may use, from noka-water.js's nokaWorld() (or the same
// numbers baked into noka_water.rs):
//   areas:   [{ id, name, kind: "lake" | "river", rings: [outer, ...holes] }]
//   bridges: [{ id, name, line, width, step, profile }] soffit above grade
//            every step metres along the line
//   walls:   [{ a, b, half }] streets crossing the water at grade
//   piers:   [{ x, z, r }] bridge columns standing in the water
//   flow:    { line, speed } the river's downstream course
export function createWaters(data) {
  const areas = data.areas.map((a) => ({ ...a, box: bounds(a.rings[0]) }));
  const bridges = data.bridges.map((b) => ({ ...b, box: bounds(b.line, b.width / 2 + 1) }));
  const walls = data.walls.map((w) => ({ ...w, box: bounds([w.a, w.b], w.half) }));
  const piers = data.piers;

  function areaAt(x, z) {
    for (let k = 0; k < areas.length; k++) {
      const a = areas[k];
      if (!within(a.box, x, z) || !inRing(a.rings[0], x, z)) continue;
      let hole = false;
      for (let h = 1; h < a.rings.length; h++) if (inRing(a.rings[h], x, z)) hole = true;
      if (!hole) return k;
    }
    return -1;
  }
  // metres to the nearest bank of an area.
  function shore(k, x, z) {
    let best = Infinity;
    for (const ring of areas[k].rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const d = segmentDistance(ring[j][0], ring[j][1], ring[i][0], ring[i][1], x, z);
        if (d < best) best = d;
      }
    return best;
  }
  // a bridge's soffit over a point, in metres above grade, or null clear of it.
  function soffit(b, x, z) {
    let walked = 0,
      bestOff = Infinity,
      bestD = 0;
    for (let i = 0; i + 1 < b.line.length; i++) {
      const ax = b.line[i][0],
        az = b.line[i][1],
        bx = b.line[i + 1][0],
        bz = b.line[i + 1][1];
      const dx = bx - ax,
        dz = bz - az;
      const l = Math.sqrt(dx * dx + dz * dz);
      if (l < 0.05) continue;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (l * l), 0, 1);
      const ex = x - ax - dx * t,
        ez = z - az - dz * t;
      const off = Math.sqrt(ex * ex + ez * ez);
      if (off < bestOff) {
        bestOff = off;
        bestD = walked + l * t;
      }
      walked += l;
    }
    if (bestOff > b.width / 2 + 0.8) return null;
    const f = bestD / b.step;
    const i = Math.min(b.profile.length - 2, Math.floor(f));
    const u = clamp(f - i, 0, 1);
    return b.profile[i] + (b.profile[i + 1] - b.profile[i]) * u;
  }
  // what stops a boat whose top stands clear metres above grade at a point:
  // "bank", "wall", "pier", "bridge" or null on open water.
  function obstacle(x, z, clear) {
    if (areaAt(x, z) < 0) return "bank";
    for (const w of walls)
      if (within(w.box, x, z) && segmentDistance(w.a[0], w.a[1], w.b[0], w.b[1], x, z) < w.half) return "wall";
    for (const p of piers) {
      const dx = x - p.x,
        dz = z - p.z;
      if (dx * dx + dz * dz < p.r * p.r) return "pier";
    }
    for (const b of bridges) {
      if (!within(b.box, x, z)) continue;
      const s = soffit(b, x, z);
      if (s !== null && s < clear) return "bridge";
    }
    return null;
  }
  // the bridge a point lies under, for the status line.
  function under(x, z) {
    for (const b of bridges) if (within(b.box, x, z) && soffit(b, x, z) !== null) return b;
    return null;
  }
  // the river's current at a point: downstream along the nearest reach.
  function flow(x, z) {
    const k = areaAt(x, z);
    if (k < 0 || areas[k].kind !== "river" || !data.flow) return [0, 0];
    const line = data.flow.line;
    let best = Infinity,
      fx = 0,
      fz = 0;
    for (let i = 1; i < line.length; i++) {
      const d = segmentDistance(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1], x, z);
      if (d < best) {
        best = d;
        const dx = line[i][0] - line[i - 1][0],
          dz = line[i][1] - line[i - 1][1];
        const l = Math.sqrt(dx * dx + dz * dz) || 1;
        fx = dx / l;
        fz = dz / l;
      }
    }
    return [fx * data.flow.speed, fz * data.flow.speed];
  }
  // a gentle profile: shallow at the banks, a lake's bed levels at 3.2 m and
  // the river's channel at 9 m.
  function depth(x, z) {
    const k = areaAt(x, z);
    if (k < 0) return 0;
    const d = shore(k, x, z);
    return areas[k].kind === "river" ? Math.min(9, 0.5 + 0.12 * d) : Math.min(3.2, 0.25 + 0.09 * d);
  }
  return { areas, bridges, walls, piers, areaAt, shore, soffit, obstacle, under, flow, depth };
}

// ------------------------------------------------------------------- boat

// a boat at rest at (x, z) pointing along (hx, hz).
export function nokaState(x, z, hx, hz) {
  const l = Math.sqrt(hx * hx + hz * hz) || 1;
  return { x, z, hx: hx / l, hz: hz / l, vx: 0, vz: 0, r: 0, phase: 0, t: 0, impact: 0, hit: null };
}

// the first hull sample that is not on open water, or null.
export function hullBlocked(waters, x, z, hx, hz, clear) {
  const sx = -hz,
    sz = hx;
  for (const [a, c] of HULL) {
    const hit = waters.obstacle(x + hx * a + sx * c, z + hz * a + sz * c, clear);
    if (hit) return { hit, x: x + hx * a + sx * c, z: z + hz * a + sz * c };
  }
  return null;
}

// what the oars, pole or engine push with this step: thrust along the boat
// and a yaw moment. input: forward and turn, each -1..1 (W/S and A/D).
// depth: the water under the boat, for the pole.
export function propulsion(variant, input, phase, depth) {
  const v = VARIANTS[variant];
  const forward = clamp(input.forward, -1, 1),
    turn = clamp(input.turn, -1, 1);
  if (variant === "motor") {
    const thrust = v.force * (forward < 0 ? forward * 0.5 : forward);
    return { thrust, moment: 0, rudder: turn, working: forward !== 0 };
  }
  // the port oar pulls harder to turn to starboard, and backs water to spin.
  const port = clamp(forward + turn, -1, 1),
    starboard = clamp(forward - turn, -1, 1);
  const working = port !== 0 || starboard !== 0;
  // a stroke bites hardest mid-sweep: a triangle over the stroke.
  const pulse = 1 - Math.abs(2 * phase - 1);
  let grip = 1;
  if (variant === "pole") grip = clamp((POLE_DEPTH - depth) / 1.5, 0, 1);
  const f = v.force * pulse * grip;
  return { thrust: (port + starboard) * f, moment: (port - starboard) * f * v.arm, rudder: 0, working };
}

// one fixed step. env: { flow: [x, z] current, wind: [x, z], depth }.
// returns the state, mutated: its position never leaves open water.
export function stepNoka(state, variant, input, env, waters, dt = NOKA_DT) {
  const v = VARIANTS[variant];
  const clear = WATER + v.height + HEADROOM;
  const hx = state.hx,
    hz = state.hz;
  const sx = -hz,
    sz = hx;
  const p = propulsion(variant, input, state.phase, env.depth);
  if (p.working) {
    state.phase += dt / v.period;
    state.phase -= Math.floor(state.phase);
  }
  // the hull feels the water it moves through: velocity relative to the current.
  const rx = state.vx - env.flow[0],
    rz = state.vz - env.flow[1];
  const u = rx * hx + rz * hz,
    w = rx * sx + rz * sz;
  let fu = p.thrust - (40 * u + 50 * u * Math.abs(u));
  let fw = -(420 * w + 300 * w * Math.abs(w));
  // wind on the crew, the canopy and the upswept ends.
  const ax = env.wind[0] - state.vx,
    az = env.wind[1] - state.vz;
  const air = Math.sqrt(ax * ax + az * az) * v.windage;
  fu += air * (ax * hx + az * hz);
  fw += air * (ax * sx + az * sz);
  // an engine's rudder only steers with water past it.
  const moment = p.moment + p.rudder * (240 * Math.abs(u) + 60);
  const n = moment - (1800 * state.r + 1200 * state.r * Math.abs(state.r));
  state.vx += ((hx * fu + sx * fw) / MASS) * dt;
  state.vz += ((hz * fu + sz * fw) / MASS) * dt;
  state.r += (n / INERTIA) * dt;
  // turn the heading by r dt toward starboard, then renormalise.
  let nx = hx + sx * state.r * dt,
    nz = hz + sz * state.r * dt;
  const l = Math.sqrt(nx * nx + nz * nz);
  nx /= l;
  nz /= l;
  const x1 = state.x + state.vx * dt,
    z1 = state.z + state.vz * dt;
  state.t += dt;
  state.impact = 0;
  state.hit = null;
  let block = hullBlocked(waters, x1, z1, nx, nz, clear);
  if (!block) {
    state.x = x1;
    state.z = z1;
    state.hx = nx;
    state.hz = nz;
    return state;
  }
  // a bump: push the velocity off whatever the hull touched, keep a little
  // of the slide along it, and try the turn and the move separately.
  state.hit = block.hit;
  let cx = state.x - block.x,
    cz = state.z - block.z;
  const cl = Math.sqrt(cx * cx + cz * cz) || 1;
  cx /= cl;
  cz /= cl;
  const into = state.vx * cx + state.vz * cz;
  if (into < 0) {
    state.vx -= cx * into * 1.3;
    state.vz -= cz * into * 1.3;
    state.impact = -into;
  }
  state.vx *= 0.85;
  state.vz *= 0.85;
  if (!hullBlocked(waters, state.x, state.z, nx, nz, clear)) {
    state.hx = nx;
    state.hz = nz;
  } else state.r *= -0.3;
  const x2 = state.x + state.vx * dt,
    z2 = state.z + state.vz * dt;
  if (!hullBlocked(waters, x2, z2, state.hx, state.hz, clear)) {
    state.x = x2;
    state.z = z2;
  } else {
    state.vx *= 0.5;
    state.vz *= 0.5;
  }
  return state;
}

// speed over the ground and the heading angle the roads use, atan2(dx, -dz).
export const nokaSpeed = (s) => Math.sqrt(s.vx * s.vx + s.vz * s.vz);
export const nokaHeading = (s) => Math.atan2(s.hx, -s.hz);

// ------------------------------------------------------------ the majhi

// a course across one water: an A* search over a 4 m grid of open water with
// room for the hull, then pulled straight between the turns. null when the
// two points share no water. deterministic: the same waters, ends and
// variant always give the same course.
export function planCourse(waters, from, to, variant = "oars", cell = 4) {
  const k = waters.areaAt(from[0], from[1]),
    goalArea = waters.areaAt(to[0], to[1]);
  if (k < 0 || goalArea < 0) return null;
  const clear = WATER + VARIANTS[variant].height + HEADROOM;
  // the grid spans both ends' waters; every water inside it is open, so
  // hatirjheel and gulshan-badda lake join where the taxi passes between them.
  const a0 = waters.areas[k].box,
    a1 = waters.areas[goalArea].box;
  const box = [Math.min(a0[0], a1[0]), Math.min(a0[1], a1[1]), Math.max(a0[2], a1[2]), Math.max(a0[3], a1[3])];
  const x0 = box[0],
    z0 = box[1];
  const nx = Math.ceil((box[2] - x0) / cell) + 1,
    nz = Math.ceil((box[3] - z0) / cell) + 1;
  const open = new Uint8Array(nx * nz);
  const rings = waters.areas.filter((a) => a.box[0] <= box[2] && a.box[2] >= box[0] && a.box[1] <= box[3] && a.box[3] >= box[1]).flatMap((a) => a.rings);
  // open water by scanlines across each row of cells, then the obstacles.
  for (let i = 0; i < nx; i++) {
    const x = x0 + i * cell;
    for (const ring of rings) {
      const cuts = [];
      for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        const [xa, za] = ring[a],
          [xb, zb] = ring[b];
        if (xa > x !== xb > x) cuts.push(za + ((x - xa) * (zb - za)) / (xb - xa));
      }
      cuts.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cuts.length; c += 2) {
        const j0 = Math.max(0, Math.ceil((cuts[c] - z0) / cell)),
          j1 = Math.min(nz - 1, Math.floor((cuts[c + 1] - z0) / cell));
        for (let j = j0; j <= j1; j++) open[i * nz + j] = 1;
      }
    }
  }
  const near = (b) => b.box;
  for (const list of [waters.bridges, waters.walls])
    for (const o of list) {
      const b = near(o);
      const i0 = Math.max(0, Math.floor((b[0] - x0) / cell)),
        i1 = Math.min(nx - 1, Math.ceil((b[2] - x0) / cell));
      const j0 = Math.max(0, Math.floor((b[1] - z0) / cell)),
        j1 = Math.min(nz - 1, Math.ceil((b[3] - z0) / cell));
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++)
          if (open[i * nz + j] && waters.obstacle(x0 + i * cell, z0 + j * cell, clear)) open[i * nz + j] = 0;
    }
  for (const p of waters.piers) {
    const i = Math.round((p.x - x0) / cell),
      j = Math.round((p.z - z0) / cell);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) if (a >= 0 && b >= 0 && a < nx && b < nz) open[a * nz + b] = 0;
  }
  // room for the hull: a cell is free when it and its eight neighbours are open.
  const free = new Uint8Array(nx * nz);
  for (let i = 1; i < nx - 1; i++)
    for (let j = 1; j < nz - 1; j++) {
      let ok = 1;
      for (let a = -1; a <= 1 && ok; a++) for (let b = -1; b <= 1; b++) if (!open[(i + a) * nz + j + b]) ok = 0;
      free[i * nz + j] = ok;
    }
  const cellOf = ([x, z]) => {
    // the nearest free cell to a point, searched outward.
    const ci = Math.round((x - x0) / cell),
      cj = Math.round((z - z0) / cell);
    for (let r = 0; r < 12; r++)
      for (let a = ci - r; a <= ci + r; a++)
        for (let b = cj - r; b <= cj + r; b++) {
          if (Math.max(Math.abs(a - ci), Math.abs(b - cj)) !== r) continue;
          if (a > 0 && b > 0 && a < nx - 1 && b < nz - 1 && free[a * nz + b]) return a * nz + b;
        }
    return -1;
  };
  const start = cellOf(from),
    goal = cellOf(to);
  if (start < 0 || goal < 0) return null;
  const gi = Math.floor(goal / nz),
    gj = goal % nz;
  const g = new Float64Array(nx * nz).fill(Infinity);
  const came = new Int32Array(nx * nz).fill(-1);
  const heap = [];
  const push = (node, f) => {
    heap.push([f, node]);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up][0] < heap[i][0] || (heap[up][0] === heap[i][0] && heap[up][1] <= heap[i][1])) break;
      [heap[up], heap[i]] = [heap[i], heap[up]];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        const less = (a, b) => heap[a][0] < heap[b][0] || (heap[a][0] === heap[b][0] && heap[a][1] < heap[b][1]);
        if (l < heap.length && less(l, m)) m = l;
        if (r < heap.length && less(r, m)) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const h = (n) => {
    const di = Math.abs(Math.floor(n / nz) - gi),
      dj = Math.abs((n % nz) - gj);
    return Math.max(di, dj) + 0.41421356 * Math.min(di, dj);
  };
  g[start] = 0;
  push(start, h(start));
  const steps = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [1, 1, Math.SQRT2]];
  let found = false;
  while (heap.length) {
    const [f, n] = pop();
    if (n === goal) {
      found = true;
      break;
    }
    if (f - h(n) > g[n] + 1e-9) continue;
    const i = Math.floor(n / nz),
      j = n % nz;
    for (const [a, b, c] of steps) {
      const m = (i + a) * nz + j + b;
      if (!free[m]) continue;
      if (a && b && !(free[(i + a) * nz + j] && free[i * nz + j + b])) continue;
      const cost = g[n] + c;
      if (cost < g[m]) {
        g[m] = cost;
        came[m] = n;
        push(m, cost + h(m));
      }
    }
  }
  if (!found) return null;
  const cells = [];
  for (let n = goal; n >= 0; n = came[n]) cells.push(n);
  cells.reverse();
  const at = (n) => [x0 + Math.floor(n / nz) * cell, z0 + (n % nz) * cell];
  // pull the string: keep a corner only where the straight line would leave free water.
  const sight = (a, b) => {
    const [ax, az] = at(a),
      [bx, bz] = at(b);
    const d = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2);
    const n = Math.ceil(d / (cell / 2));
    for (let s = 0; s <= n; s++) {
      const x = ax + ((bx - ax) * s) / n,
        z = az + ((bz - az) * s) / n;
      if (!free[Math.round((x - x0) / cell) * nz + Math.round((z - z0) / cell)]) return false;
    }
    return true;
  };
  const kept = [cells[0]];
  let anchor = 0;
  for (let i = 2; i < cells.length; i++)
    if (!sight(cells[anchor], cells[i])) {
      kept.push(cells[i - 1]);
      anchor = i - 1;
    }
  kept.push(cells.at(-1));
  const points = kept.map(at);
  points[0] = [from[0], from[1]];
  points[points.length - 1] = [to[0], to[1]];
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return { points, length, area: k };
}

// the majhi at the oars: steer for the next turn of a course, slowing to
// come alongside at its end. returns the input for stepNoka and whether the
// boat has arrived. course.next advances as turns are passed.
export function majhi(state, course) {
  const pts = course.points;
  course.next ??= 1;
  while (course.next < pts.length - 1) {
    const [x, z] = pts[course.next];
    if (Math.hypot(x - state.x, z - state.z) > 9) break;
    course.next++;
  }
  const [tx, tz] = pts[course.next];
  const dx = tx - state.x,
    dz = tz - state.z;
  const d = Math.hypot(dx, dz);
  const last = course.next === pts.length - 1;
  const speed = nokaSpeed(state);
  if (last && d < 6 && speed < 0.9) return { input: { forward: 0, turn: 0 }, arrived: true };
  // the bearing error, positive to starboard, (-hz, hx).
  const cross = state.hx * dz - state.hz * dx,
    dot = state.hx * dx + state.hz * dz;
  const error = Math.atan2(cross, dot);
  const turn = clamp(error * 2.2 - state.r * 1.2, -1, 1);
  let forward = Math.abs(error) < 0.9 ? 1 : 0.15;
  if (last) forward = Math.min(forward, d > 22 ? 1 : speed > d / 12 + 0.3 ? -0.6 : 0.35);
  return { input: { forward, turn }, arrived: false };
}
