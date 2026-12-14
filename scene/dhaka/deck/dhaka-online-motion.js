// remote motion and roster notices for online play, kept free of rendering so
// they can be tested without a scene. the motion smoothing is adapted from the
// upstream project's hosting/online.js (MIT, see software-license.txt).

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// ease between the close and distant update rates. an abrupt change in
// playback delay would make the driver reverse as they cross a boundary.
// a lost or late update stretches the gap; a teleport, a new vehicle or the
// start or end of a ride starts a fresh track instead of sliding across town.
export class Motion {
  frames = [];
  interval = 80;
  delay = 120;
  sampled = 0;

  push({ pose, timestamp }, received) {
    const prev = this.frames.at(-1);
    if (prev && timestamp <= prev.timestamp) return;
    const gap = prev ? timestamp - prev.timestamp : 0;
    if (prev && (gap > 2000 || received - prev.received > 2000 || prev.pose.walking !== pose.walking ||
        prev.pose.vehicle !== pose.vehicle || prev.pose.travel !== pose.travel ||
        Math.hypot(pose.x - prev.pose.x, pose.z - prev.pose.z) > Math.max(16, 2 + gap / 10))) this.frames.length = 0;
    let time = received;
    if (this.frames.length) {
      const predicted = prev.time + gap;
      time = Math.max(prev.time + 1, predicted + clamp(received - predicted, -5, 5));
      if (Math.abs(time - received) > 200) {
        this.frames.length = 0;
        time = received;
      }
    }
    if (this.frames.length) this.interval += (clamp(gap, 70, 350) - this.interval) * 0.5;
    else {
      this.interval = 80;
      this.delay = 120;
      this.sampled = received;
    }
    this.frames.push({ time, received, timestamp, pose });
    if (this.frames.length > 8) this.frames.shift();
  }

  // the newest known position, for the map.
  get latest() {
    return this.frames.at(-1)?.pose;
  }

  sample(now) {
    if (!this.frames.length) return;
    const step = clamp(now - this.sampled, 0, 80) * 0.32;
    this.sampled = now;
    this.delay += clamp(clamp(this.interval + 40, 120, 370) - this.delay, -step, step);
    const at = now - this.delay;
    while (this.frames.length > 2 && this.frames[1].time <= at) this.frames.shift();
    const [a, b] = this.frames;
    if (!b || at < a.time) return a?.pose;
    const extra = Math.abs(b.pose.speed) > 0.1 ? Math.min(100, this.interval * 0.8) : 0;
    const t = (Math.min(at, b.time + extra) - a.time) / Math.max(1, b.time - a.time);
    const pose = { ...b.pose };
    for (const k of ["x", "z", "carX", "carZ", "roadY", "roadPitch"]) {
      const x = a.pose[k] || 0;
      pose[k] = x + ((b.pose[k] || 0) - x) * t;
    }
    for (const k of ["heading", "carHeading"]) {
      const delta = b.pose[k] - a.pose[k];
      pose[k] = a.pose[k] + Math.atan2(Math.sin(delta), Math.cos(delta)) * t;
    }
    return pose;
  }
}

// join and leave notices, each at most once per driver every 20 seconds, so a
// car hovering at the 240 m edge does not chatter. pure, for the unit test.
export class Arrivals {
  known = null;
  said = new Map();

  // players: the roster without me. returns [{ kind: "join" | "leave", player }].
  update(players, now) {
    const current = new Map(players.map(p => [p.id, p]));
    const notes = [];
    if (this.known) {
      for (const [id, player] of current) if (!this.known.has(id)) notes.push({ kind: "join", player });
      for (const [id, player] of this.known) if (!current.has(id)) notes.push({ kind: "leave", player });
    }
    this.known = current;
    return notes.filter(({ kind, player }) => {
      const key = kind + ":" + player.id;
      if (now - (this.said.get(key) ?? -Infinity) < 20_000) return false;
      this.said.set(key, now);
      return true;
    });
  }

  reset() {
    this.known = null;
  }
}
