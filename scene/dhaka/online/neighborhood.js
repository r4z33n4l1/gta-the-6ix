// the spatial index behind each district: enter within 240 m, leave beyond 270 m,
// nearest-first with a small lead for peers already on screen.
// copied from the upstream project's hosting/neighborhood.js (MIT, see LICENSE).
// dhaka's atlas spans about ±47 cells in x and z, well inside the key stride.

export const enterRadius = 240;
export const exitRadius = 270;
const retentionMeters = 10;

// one cell in any direction covers the entire exit radius, even across zero.
// use the same key spacing as the street grid for signed local coordinates.
const stride = 65536;
const cell = (x, z) => Math.floor(x / exitRadius) * stride + Math.floor(z / exitRadius);

// a walker sees the world from their feet, but others can still see their parked car.
export function distanceSquared(viewer, other) {
  const { x, z } = viewer.pose;
  const p = other.pose;
  const body = (p.x - x) ** 2 + (p.z - z) ** 2;
  return p.walking ? Math.min(body, (p.carX - x) ** 2 + (p.carZ - z) ** 2) : body;
}

function byDistance(a, b) {
  if (a.distance !== b.distance) return a.distance - b.distance;
  if (a.player.id === b.player.id) return 0;
  return a.player.id < b.player.id ? -1 : 1;
}

export class Neighborhood {
  #entries = new Map();
  #cells = new Map();
  #query = 0;

  get(id) {
    return this.#entries.get(id)?.player;
  }

  put(player) {
    const { id, pose } = player;
    if (!pose) return this.remove(id);
    const body = cell(pose.x, pose.z);
    const car = pose.walking ? cell(pose.carX, pose.carZ) : body;
    const current = this.#entries.get(id);
    if (current?.body === body && current.car === car) {
      current.player = player;
      return;
    }
    if (current) this.remove(id);
    const keys = body === car ? [body] : [body, car];
    const entry = { player, body, car, keys, seen: 0 };
    this.#entries.set(id, entry);
    for (const key of keys) {
      if (!this.#cells.has(key)) this.#cells.set(key, new Set());
      this.#cells.get(key).add(entry);
    }
  }

  remove(id) {
    const entry = this.#entries.get(id);
    if (!entry) return;
    this.#entries.delete(id);
    for (const key of entry.keys) {
      const bucket = this.#cells.get(key);
      bucket.delete(entry);
      if (!bucket.size) this.#cells.delete(key);
    }
  }

  nearby(id, previousIds = [], limit = 16) {
    const viewer = this.#entries.get(id);
    if (!viewer || limit <= 0) return [];
    const previous = previousIds instanceof Set ? previousIds : new Set(previousIds);
    const picks = [];
    const query = ++this.#query;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const bucket = this.#cells.get(viewer.body + dx * stride + dz);
      if (!bucket) continue;
      for (const entry of bucket) {
        // the same walker may be indexed in both a sidewalk and a parking cell.
        if (entry === viewer || entry.seen === query) continue;
        entry.seen = query;
        const player = entry.player;
        const distance = distanceSquared(viewer.player, player);
        if (distance > exitRadius ** 2) continue;
        const retained = previous.has(player.id);
        if (!retained && distance > enterRadius ** 2) continue;

        // keep only the best few candidates even if everyone starts on the same street.
        // a small lead for existing peers avoids rapid swaps at the last visible slot.
        const score = Math.sqrt(distance) - (retained ? retentionMeters : 0);
        let i = picks.length;
        while (i > 0) {
          const ahead = picks[i - 1];
          if (ahead.score < score || (ahead.score === score && ahead.player.id < player.id)) break;
          if (i < limit) picks[i] = ahead;
          i--;
        }
        if (i < limit) picks[i] = { player, distance, score };
      }
    }
    // ranking bias only affects membership. send the actual closest peers first.
    if (previous.size) picks.sort(byDistance);
    return picks.map(pick => pick.player);
  }

  // a private room: every other member, nearest first, at any distance.
  everyone(id, limit = 16) {
    const viewer = this.#entries.get(id);
    if (!viewer || limit <= 0) return [];
    const picks = [];
    for (const entry of this.#entries.values()) {
      if (entry === viewer) continue;
      picks.push({ player: entry.player, distance: distanceSquared(viewer.player, entry.player) });
    }
    picks.sort(byDistance);
    return picks.slice(0, limit).map(pick => pick.player);
  }
}
