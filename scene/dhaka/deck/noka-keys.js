// who the noka's majhi listens to. E is the car's "get out" first: in a car,
// stopped beside a ghat or settled in a lake, E always leaves the car. only a
// player on foot, out of the water and outdoors may hire with E. pure, so
// noka.test.mjs pins the rule; noka.js asks it before claiming any key.
import { parseWaterPose } from "./water-physics.js";

// on foot, outdoors and not swimming (water-physics.js's published pose).
export function canHire(pose) {
  if (!pose || !pose.walking || pose.room) return false;
  return !parseWaterPose(pose.water)?.swimming;
}

// whether E goes to the majhi rather than to the car or the walker.
export function hireTakesE({ phase, pose, near, typing = false, flight = false }) {
  return phase === "idle" && Boolean(near) && !typing && !flight && canHire(pose);
}

// whether b and the transit button may offer a ghat: on foot (not swimming),
// or in a car that is still dry, which is parked at the kerb on hiring.
export function ghatOffered(pose) {
  if (!pose || pose.room) return false;
  const water = parseWaterPose(pose.water);
  if (pose.walking) return !water?.swimming;
  return !(water && water.sunk > 0);
}
