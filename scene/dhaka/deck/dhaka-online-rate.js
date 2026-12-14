// how often a player sends their pose. the free plan bills incoming websocket
// messages (20 to a request), so a pose is sent only as often as someone can
// see the difference: fast beside another car, rarely when nobody is near, and
// never while parked, since an unchanged pose is not resent. pure, so the game
// client and the load-test bots share it.

// the runtime answers this text itself, without waking the relay or billing it.
export const keepalive = "ping";
export const keepaliveMs = 10_000;

// peers: other players on the roster. nearest: metres to the closest of them,
// or Infinity. speed: the local car's speed in m/s.
export function sendInterval({ peers = 0, nearest = Infinity, speed = 0 } = {}) {
  // alone: often enough that a newcomer at 240 m sees the car within a second
  // or two, after which both sides speed up.
  if (!peers) return 1500;
  // only room friends across the city: a map marker a second is plenty.
  if (nearest > 270) return 1000;
  // idling at a signal beside someone: the engine and wheels barely change.
  if (Math.abs(speed) < 0.3) return 400;
  // the relay ticks every 80 ms and peers play back 120 ms or more behind, so
  // ten poses a second is only worth paying for bumper to bumper.
  if (nearest < 40) return 100;
  if (nearest < 100) return 150;
  return 250;
}

// the fields a peer draws, rounded so that a parked car's bytes repeat.
const round = (v, step) => Number((Math.round((v || 0) / step) * step).toFixed(3));
export function wirePose(local) {
  const { x, z, heading, carX, carZ, carHeading, walking, speed, steering, slip,
    impact, rpm, gear, throttle, brake, roadY, roadPitch, vehicle, paint } = local;
  return {
    vehicle, track: false, paint, walking,
    x: round(x, 0.01), z: round(z, 0.01), heading: round(heading, 0.001),
    carX: round(carX, 0.01), carZ: round(carZ, 0.01), carHeading: round(carHeading, 0.001),
    speed: round(speed, 0.01), steering: round(steering, 0.001), slip: round(slip, 0.01),
    impact: round(impact, 0.01), rpm: round(rpm, 10), gear: gear | 0, throttle: round(throttle, 0.01),
    brake: round(brake, 0.01), roadY: round(roadY, 0.01), roadPitch: round(roadPitch, 0.001),
  };
}

// a jump between two consecutive local frames that no vehicle could drive: a
// restart, the end of a ride, the garage or a race reset. the client then tells
// the relay first, which excuses one jump (rationed to a few a minute).
export function jumped(previous, next, seconds) {
  if (!previous) return false;
  const reach = 20 + 95 * Math.max(0, seconds);
  const moved = (a, b, c, d) => (a - c) ** 2 + (b - d) ** 2 > reach * reach;
  return moved(previous.x, previous.z, next.x, next.z) || moved(previous.carX, previous.carZ, next.carX, next.carZ);
}
