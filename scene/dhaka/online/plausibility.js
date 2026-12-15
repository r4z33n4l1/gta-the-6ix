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
//
// rides are understood without a notice too: boarding checks only the body
// (the car stays parked behind), a ride is checked at the rider's own top speed,
// and getting off may leave the car where it was parked or bring it along.

import { cleanPose } from "./districts.js";

// top speeds in metres a second, with headroom over the simulation: the cars
// top out near 70 m/s on the expressway, a cng near 20 and a rickshaw near 6.
// a long fall from a flyover or a shunt can briefly add a little more.
export const maxSpeed = {
  sedan: 95, trail: 90, cng: 32, rickshaw: 14, foot: 14,
  boat: 25, metro: 45, bus: 30,
  // a swimmer manages 1.25 m/s; a river adds its current, and stepping out of
  // a car into the water is covered by the step slack.
  swim: 6,
  // a passenger in a hired cng or rickshaw (hail.js) can fast-forward the
  // autopilot ×4: 4 × 11 m/s and 4 × 4.6 m/s, with the same headroom.
  "cng-ride": 55, "rickshaw-ride": 24,
  // a noka: rowed at about 2 m/s, the shallow engine near 4.5, and a majhi's
  // ride fast-forwarded ×8 (noka.js), with the same headroom.
  noka: 24,
};
// a rider's speed class. a hired cng is not driven, so it has its own limit.
const riders = { cng: "cng-ride", rickshaw: "rickshaw-ride" };
// metres excused on every step: gps-free float noise, a stall's burst and a
// walker stepping out of a parked car.
export const slackMeters = 25;
export const stepGrace = 1.25;
// reasons a client may give for a jump.
export const sanctioned = new Set(["restart", "fly", "metro", "boat", "bus", "cng", "rickshaw", "noka", "garage", "race", "resume"]);
export const travelsPerMinute = 8;
// a notice excuses the next jump within this time.
export const travelWindowMs = 20_000;
// strikes decay; this many inside a minute ends the seat.
export const strikeLimit = 8;
export const strikeWindowMs = 60_000;

// the speed class of a cleaned pose (or of a guard's compact reference).
export function kindOf(pose) {
  if (pose.k) return pose.k;
  if (pose.travel) return riders[pose.travel] ?? pose.travel;
  if (pose.walking && pose.swim !== undefined) return "swim";
  return pose.walking ? "foot" : (maxSpeed[pose.vehicle] ? pose.vehicle : "sedan");
}

// fresh per-seat state. lives on the socket attachment, so it survives hibernation.
// parked: where the car was left when the player boarded a ride.
// trail: the references before the last, for a pose delayed by the network.
// anchor, next: older references that bound the average speed.
export const freshGuard = () => ({
  last: null, at: 0, trail: [], anchor: null, next: null, pass: 0, passes: [], strikes: [], parked: null,
});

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
// r marks a rider, whose car fields are only their own position.
const compact = (pose, k) => (pose.travel
  ? { x: pose.x, z: pose.z, carX: pose.x, carZ: pose.z, k, r: 1 }
  : { x: pose.x, z: pose.z, carX: pose.carX, carZ: pose.carZ, k });

// how many references before the last one a pose may also be measured from.
export const trailLength = 2;
// an anchor at least this old bounds the average speed too: the per-step
// slack alone would let a client that sends 20 poses a second gain 25 m each.
export const anchorMs = 2000;

// returns { ok, pose, reason }. ok poses become the new reference. a rejected
// pose leaves the reference alone, so a stream of bad poses never walks the
// car anywhere. a reported speed beyond the kind's limit is clamped, not fatal.
//
// the clock is the server's, so it sees arrival times: a pose held up by a
// network spike and the prompt one after it arrive close together, though a
// second of driving lies between them. each pose is therefore also measured
// from the two references before the last, with their own times. and it must
// also fit an anchor two to four seconds old, which keeps the per-step slack
// from adding up.
export function checkMove(guard, pose, now) {
  const kind = kindOf(pose);
  const limit = maxSpeed[kind];
  let out = pose;
  if (Math.abs(pose.speed) > limit) out = { ...pose, speed: Math.sign(pose.speed) * limit };
  const last = guard.last;
  const accept = (reason, trail) => {
    // boarding a ride leaves the car where it was parked.
    if (out.travel && !last?.r) guard.parked = last ? { x: last.carX, z: last.carZ } : null;
    guard.trail = trail ? [{ ...last, at: guard.at }, ...(guard.trail ?? [])].slice(0, trailLength) : [];
    guard.last = compact(out, kind);
    guard.at = now;
    // a jump starts the anchors afresh; otherwise roll them every two seconds.
    if (!trail || !guard.anchor) guard.anchor = guard.next = { ...guard.last, at: now };
    else if (now - guard.next.at >= anchorMs) {
      guard.anchor = guard.next;
      guard.next = { ...guard.last, at: now };
    }
    return reason ? { ok: true, pose: out, reason } : { ok: true, pose: out };
  };
  if (!last) return accept(null, false);
  const fits = (ref, at) => {
    const seconds = Math.max(0, now - at) / 1000;
    const reach = Math.max(limit, maxSpeed[kindOf(ref)]) * seconds * stepGrace + slackMeters;
    // the body moves within reach; a parked car may only move while it is driven
    // (or tows along with a walker's own reach, which covers stepping back in).
    // a rider has no car: boarding leaves it parked, and getting off finds it
    // either where it was parked or brought along to the stop.
    const carAt = { x: out.carX, z: out.carZ };
    return within(out, ref, reach) && (Boolean(out.travel) || within(carAt, { x: ref.carX, z: ref.carZ }, reach) ||
      Boolean(ref.r && guard.parked && within(carAt, guard.parked, slackMeters)));
  };
  const anchored = !guard.anchor || fits(guard.anchor, guard.anchor.at);
  if (anchored && (fits(last, guard.at) || (guard.trail ?? []).some(ref => fits(ref, ref.at)))) return accept(null, true);
  if (guard.pass > now) {
    // one notice, one jump.
    guard.pass = 0;
    return accept("travel", false);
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

// the relay's verdict on one motion message: a travel notice, an away or a
// pose. shared by the socket host (rooms.js) and the journey tests.
// returns { pose } for an accepted pose, { reject: true } when the message
// earns a strike, and {} otherwise.
export function judge(guard, msg, now) {
  if (msg?.type === "travel") {
    // an unknown reason is a modified client. a sanctioned notice past its
    // ration is ignored: only a jump that follows it is refused.
    if (typeof msg.reason !== "string" || !sanctioned.has(msg.reason)) return { reject: true };
    noteTravel(guard, msg.reason, now);
    return {};
  }
  if (msg?.type === "away") {
    noteAway(guard, now);
    return {};
  }
  if (msg?.type === "pose") {
    const pose = cleanPose(msg.pose);
    if (!pose) return { reject: true };
    const moved = checkMove(guard, pose, now);
    return moved.ok ? { pose: moved.pose } : { reject: true };
  }
  return {};
}
