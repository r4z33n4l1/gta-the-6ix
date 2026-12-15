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
    // a swimmer's dive (0 at the surface to 1); absent on land.
    ...(walking && Number.isFinite(local.swim) ? { swim: round(local.swim, 0.01) } : {}),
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

// what a rider shares: the water taxi (transit.js names it "water"), the mrt,
// a bus, or a hired cng or rickshaw as a passenger.
// a noka (noka.js) is rowed or hired at a ghat.
const riderKinds = { water: "boat", boat: "boat", metro: "metro", bus: "bus", cng: "cng", rickshaw: "rickshaw", noka: "noka" };
export const riderKind = kind => riderKinds[kind] ?? null;
// an away shorter than this is still covered by the relay's own excuse for it.
export const awayExcuseMs = 15_000;

// the client's half of the motion check: which packets to send this frame.
// the relay refuses a position no vehicle could reach, so before any jump the
// client says why with a travel notice: boarding or leaving a ride, a restart,
// the garage, a return after a long away (a flight, a hidden tab) or a new
// connection, where the relay may remember a position from before a reload.
// pure, so the journey tests replay it against the relay's rules.
export class Publisher {
  sent = undefined;
  lastSent = -Infinity;
  lastFrame = null;
  lastFrameAt = 0;
  rode = null;
  excuse = null;
  awayAt = null;

  // every welcome, the first and each renewal: the relay may hold a position
  // from a previous page, so the first pose carries a notice.
  welcome() {
    this.sent = undefined;
    this.excuse = "resume";
  }

  // local: the street pose (vehicle already one the relay knows), or null
  // while paused, flying, riding or replaying. riding: { kind, at } or null.
  // interval: the current send interval. send(packet) returns whether the
  // socket took it.
  frame(local, now, riding, interval, send) {
    if (!local) {
      const kind = riderKind(riding?.kind);
      const at = riding?.at;
      if (kind && at && Number.isFinite(at.x) && Number.isFinite(at.z)) {
        // boarding: the rider appears at the stop or the hired vehicle.
        if (this.rode !== kind) {
          this.rode = kind;
          this.excuse = kind;
        }
        this.awayAt = null;
        // a coarse position once a second.
        if (now - this.lastSent < 1000 && !this.excuse) return;
        this.post({ travel: kind, x: round(at.x, 0.1), z: round(at.z, 0.1), heading: 0 }, now, send);
        return;
      }
      // paused, flying or in a replay: withdraw the street position.
      if (this.sent !== null && send({ type: "away" })) {
        this.sent = null;
        this.awayAt = now;
      }
      return;
    }
    // getting off: the street pose is at the stop, the car parked or brought along.
    if (this.rode) {
      this.excuse = this.rode;
      this.rode = null;
    }
    // the relay's own excuse for an away lasts 20 s. a flight or a long hidden
    // tab can return the player further than their vehicle could have gone.
    if (this.awayAt !== null && now - this.awayAt > awayExcuseMs) this.excuse ??= "resume";
    this.awayAt = null;
    // a restart, the garage or a race reset moves the car further than it could drive.
    if (jumped(this.lastFrame, local, (now - this.lastFrameAt) / 1000)) this.excuse ??= "restart";
    this.lastFrame = { x: local.x, z: local.z, carX: local.carX, carZ: local.carZ };
    this.lastFrameAt = now;
    if (now - this.lastSent < interval && !this.excuse) return;
    this.post(wirePose(local), now, send);
  }

  post(pose, now, send) {
    const key = JSON.stringify(pose);
    if (key === this.sent) return;
    if (this.excuse) {
      if (!send({ type: "travel", reason: this.excuse })) return;
      this.excuse = null;
    }
    if (send({ type: "pose", pose })) {
      this.sent = key;
      this.lastSent = now;
    }
  }
}
