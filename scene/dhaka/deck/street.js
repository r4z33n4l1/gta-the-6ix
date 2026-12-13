// what dhaka's street modules share each frame. the fleet writes the vehicles
// it was handed by traffic.js, the crowd writes the clock, focus and stops.
// nothing here is saved or replayed: it only couples ambient traffic and crowds.
export const street = {
  // every street vehicle in the last traffic update, in world metres.
  vehicles: [],
  // local clock hour and seconds of ambient time.
  hour: 15,
  seconds: 0,
  // where the player or camera is, for level of detail.
  focus: { x: 0, z: 0 },
  // bus stops on the main roads: { x, z, dx, dz } with (dx, dz) along the kerb.
  stops: [],
  // people crossing mid-block this frame, for traffic to yield to.
  crossers: [],
  // the evening rush: the hour's traffic activity, as traffic-flow.js reads it.
  demand: 1,
  // whether it is raining, from the weather panel.
  rain: false,
};

// the main roads are the divided avenues, multi-lane one-way carriageways and
// any wide two-way road. side roads are the narrow two-way lanes rickshaws own.
export function roadClass(width = 0, one = false) {
  if (one ? width >= 6.5 : width >= 9) return "main";
  return width < 4.6 ? "lane" : "side";
}

// lanes in one direction of travel, as traffic-flow.js lays them out.
export function lanesOf(width = 6, one = false) {
  if (one) return Math.max(1, Math.round(width / 3.6));
  return width > 13 ? 2 : 1;
}
