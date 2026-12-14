// a hired rickshaw or cng driving itself along a route from routes.js. it
// keeps to the left lane, slows for bends, rolls carefully through junctions,
// stops at red lights and for the vehicle ahead, and honks through a jam the
// dhaka way when it has waited long enough. pure: the same route and the same
// dt sequence always give the same poses.
export const pilots = {
  // top speed m/s, acceleration, braking, lane offset from the centre line.
  cng: { top: 11, accel: 1.9, brake: 3.6, lane: 1.4, corner: 3.2 },
  rickshaw: { top: 4.6, accel: 0.75, brake: 2.2, lane: 1.8, corner: 2.2 },
};

const angle = (ax, az, bx, bz) => Math.atan2(ax * bz - az * bx, ax * bx + az * bz);

export function createAutopilot(points, kind = "cng") {
  const pilot = pilots[kind];
  const lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = lengths.at(-1);
  // the slowest safe speed at each bend: a sharp corner or junction is a crawl.
  const bends = [];
  for (let i = 1; i < points.length - 1; i++) {
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i],
      [cx, cz] = points[i + 1];
    const turn = Math.abs(angle(bx - ax, bz - az, cx - bx, cz - bz));
    if (turn > 0.25) bends.push({ at: lengths[i], speed: Math.max(pilot.corner, pilot.top * (1 - Math.min(1, turn / 1.3) * 0.8)) });
  }
  const state = { s: 0, speed: 0, waited: 0, squeeze: 0, done: length < 1, length };

  function frame(s) {
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < s) i++;
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i];
    const span = lengths[i] - lengths[i - 1] || 1;
    const t = Math.max(0, Math.min(1, (s - lengths[i - 1]) / span));
    const dx = (bx - ax) / span,
      dz = (bz - az) / span;
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx, dz };
  }

  // the pose on the road: shifted left of the centre line, as dhaka drives.
  function pose() {
    const f = frame(Math.min(state.s, length));
    const lane = pilot.lane * Math.min(1, state.s / 6, (length - state.s) / 6 + 0.25);
    return {
      x: f.x + f.dz * lane,
      z: f.z - f.dx * lane,
      heading: Math.atan2(f.dx, -f.dz),
      dx: f.dx,
      dz: f.dz,
      speed: state.speed,
      along: state.s,
      left: Math.max(0, length - state.s),
    };
  }

  // stop: metres to a red light or the vehicle ahead (Infinity when clear).
  // light: whether that stop is a signal, which is never honked through.
  function step(dt, { stop = Infinity, light = false } = {}) {
    if (state.done || !(dt > 0)) return pose();
    let target = pilot.top;
    for (const b of bends) {
      const d = b.at - state.s;
      if (d < -3 || d > 60) continue;
      target = Math.min(target, Math.sqrt(b.speed ** 2 + 2 * pilot.brake * 0.6 * Math.max(0, d)));
    }
    // arrive gently at the kerb.
    target = Math.min(target, Math.sqrt(2 * pilot.brake * 0.5 * Math.max(0, length - state.s)) + 0.3);
    // after eight seconds stuck behind traffic, squeeze past it for a while.
    // a red light is always waited out.
    state.squeeze = Math.max(0, state.squeeze - dt);
    const blocked = Number.isFinite(stop) && (light || state.squeeze === 0);
    if (blocked) target = Math.min(target, Math.sqrt(2 * pilot.brake * Math.max(0, stop - 1.5)));
    if (blocked && !light && state.speed < 0.3) {
      state.waited += dt;
      if (state.waited > 8) {
        state.squeeze = 3;
        state.waited = 0;
      }
    } else if (!blocked) state.waited = 0;
    const change = target > state.speed ? pilot.accel * dt : -pilot.brake * 1.5 * dt;
    state.speed = Math.max(0, change > 0 ? Math.min(target, state.speed + change) : Math.max(target, state.speed + change));
    state.s = Math.min(length, state.s + state.speed * dt);
    if (length - state.s < 0.4 && state.speed < 0.6) {
      state.s = length;
      state.speed = 0;
      state.done = true;
    }
    return pose();
  }

  return { state, step, pose, frame, length };
}
