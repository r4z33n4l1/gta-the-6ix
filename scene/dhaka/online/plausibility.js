// server-side plausibility for guest motion. there are no accounts, so the
// relay cannot ban anyone; it can refuse motion no car in this city could make
// and hang up on a client that keeps trying. pure, so the rules are unit tested.
//
// a pose is checked against the last accepted one, using the server's clock:
// the distance covered must fit the fastest of the two vehicle kinds, plus a
// fixed allowance for jitter and a burst after a network stall. a client that
// restarts, flies, rides the mrt, a boat or a bus says so first ("travel"), and
// each such notice excuses one jump. notices are rationed so they cannot be
// used to teleport at will.

// top speeds in metres a second, with headroom over the simulation: the cars
// top out near 70 m/s on the expressway, a cng near 20 and a rickshaw near 6.
// a long fall from a flyover or a shunt can briefly add a little more.
export const maxSpeed = {
  sedan: 95, trail: 90, cng: 32, rickshaw: 14, foot: 14,
  boat: 25, metro: 45, bus: 30,
};
// metres excused on every step: gps-free float noise, a stall's burst and a
// walker stepping out of a parked car.
export const slackMeters = 25;
export const stepGrace = 1.25;
// reasons a client may give for a jump.
export const sanctioned = new Set(["restart", "fly", "metro", "boat", "bus", "cng", "rickshaw", "garage", "race", "resume"]);
export const travelsPerMinute = 8;
// a notice excuses the next jump within this time.
export const travelWindowMs = 20_000;
// strikes decay; this many inside a minute ends the seat.
export const strikeLimit = 8;
export const strikeWindowMs = 60_000;

// the speed class of a cleaned pose (or of a guard's compact reference).
export function kindOf(pose) {
  if (pose.k) return pose.k;
  if (pose.travel) return pose.travel;
  return pose.walking ? "foot" : (maxSpeed[pose.vehicle] ? pose.vehicle : "sedan");
}

// fresh per-seat state. lives on the socket attachment, so it survives hibernation.
export const freshGuard = () => ({ last: null, at: 0, pass: 0, passes: [], strikes: [] });

// a client reports a sanctioned travel. returns false once it is over its ration.
export function noteTravel(guard, reason, now) {
  if (!sanctioned.has(reason)) return false;
  guard.passes = guard.passes.filter(t => now - t < 60_000);
  if (guard.passes.length >= travelsPerMinute) return false;
  guard.passes.push(now);
  guard.pass = now + travelWindowMs;
  return true;
}

// an "away" (pause, transit or flight) excuses the next jump too, since the
// player may return anywhere: the ration is shared with travel notices.
export const noteAway = (guard, now) => noteTravel(guard, "resume", now);

function within(a, b, metres) {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2 <= metres * metres;
}

// the reference keeps only what the check needs: socket attachments are small.
const compact = (pose, k) => ({ x: pose.x, z: pose.z, carX: pose.carX, carZ: pose.carZ, k });

// returns { ok, pose, reason }. ok poses become the new reference. a rejected
// pose leaves the reference alone, so a stream of bad poses never walks the
// car anywhere. a reported speed beyond the kind's limit is clamped, not fatal.
export function checkMove(guard, pose, now) {
  const kind = kindOf(pose);
  const limit = maxSpeed[kind];
  let out = pose;
  if (Math.abs(pose.speed) > limit) out = { ...pose, speed: Math.sign(pose.speed) * limit };
  const last = guard.last;
  if (!last) {
    guard.last = compact(out, kind);
    guard.at = now;
    return { ok: true, pose: out };
  }
  const seconds = Math.max(0, now - guard.at) / 1000;
  const fastest = Math.max(limit, maxSpeed[kindOf(last)]);
  const reach = fastest * seconds * stepGrace + slackMeters;
  // the body moves within reach; a parked car may only move while it is driven
  // (or tows along with a walker's own reach, which covers stepping back in).
  const body = within(out, last, reach);
  const car = within({ x: out.carX, z: out.carZ }, { x: last.carX, z: last.carZ }, reach);
  if (body && car) {
    guard.last = compact(out, kind);
    guard.at = now;
    return { ok: true, pose: out };
  }
  if (guard.pass > now) {
    // one notice, one jump.
    guard.pass = 0;
    guard.last = compact(out, kind);
    guard.at = now;
    return { ok: true, pose: out, reason: "travel" };
  }
  return { ok: false, reason: "teleport" };
}

// record a strike, at most one a second, so a burst of stale poses after one
// glitch costs one strike, while a client that keeps teleporting or sending
// impossible poses for several seconds is disconnected. returns true when the
// seat should end.
export function strike(guard, now) {
  guard.strikes = guard.strikes.filter(t => now - t < strikeWindowMs);
  if (guard.strikes.length && now - guard.strikes.at(-1) < 1000) return false;
  guard.strikes.push(now);
  return guard.strikes.length >= strikeLimit;
}
