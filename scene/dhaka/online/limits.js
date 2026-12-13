// the relay's in-memory rate limits, kept pure so they can be tested without
// a runtime. the numbers match the upstream project's hosting/drive-rooms.js (MIT).

export const frameMs = 80;
// allow a short network stall to drain in one burst. sustained input stays at 20 hz.
export const burst = 24;
export const refillMs = 50;
export const messageBytes = 768;
export const joinsPerMinute = 10;
export const joinRecords = 512;

// spend one credit per socket message. returns false once the sender is over budget.
export function spend(player, now) {
  player.credits = Math.min(burst, player.credits + (now - player.updated) / refillMs) - 1;
  player.updated = now;
  return player.credits >= 0;
}

// fixed one-minute windows per guest. records are inserted in expiry order,
// so a sweep can stop at the first live one. bounded even across many guests.
export class JoinWindows {
  records = new Map();

  admit(account, now) {
    for (const [id, record] of this.records) {
      if (record.until > now) break;
      this.records.delete(id);
    }
    const record = this.records.get(account);
    if (record) return ++record.count <= joinsPerMinute;
    if (this.records.size >= joinRecords) return false;
    this.records.set(account, { count: 1, until: now + 60_000 });
    return true;
  }
}
