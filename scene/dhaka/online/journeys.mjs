// every way a player's position can jump or outrun their vehicle, replayed as
// the game client sends it (deck/dhaka-online-rate.js's Publisher) against the
// relay's motion rules (plausibility.js's judge, as rooms.js applies them).
// deterministic: a 60 fps game clock, a fixed latency pattern and no timers.
// journeys.test.mjs expects every journey here to end connected and unstruck.

import { finishes } from "../../../deck/vehicle-options.js";
import { burst, messageBytes, spend } from "./limits.js";

const paint = finishes[0][1];
const frameMs = 1000 / 60;

// a street pose as the game publishes it: driving (car under the body) or on foot.
export function street(x, z, extra = {}) {
  const walking = Boolean(extra.walking);
  return {
    x, z, heading: 0.3, carX: x, carZ: z, carHeading: 0.3, walking, speed: walking ? 1.4 : 12,
    steering: 0, slip: 0, impact: 0, rpm: 2400, gear: 3, throttle: 0.4, brake: 0, roadY: 0, roadPitch: 0,
    vehicle: "sedan", track: false, paint, ...extra,
  };
}

// one relay seat, judged the way rooms.js judges it: the rate limit, the
// motion verdict and the strike count. guard outlives a reconnect.
export class Seat {
  constructor({ judge, strike, freshGuard }, guard = freshGuard()) {
    this.rules = { judge, strike };
    this.guard = guard;
    this.player = { credits: burst, updated: 0 };
    this.closed = null;
    this.pose = null;
    this.rejected = 0;
    this.accepted = 0;
  }

  receive(msg, now) {
    if (this.closed) return;
    const raw = JSON.stringify(msg);
    if (!spend(this.player, now) || raw.length > messageBytes) {
      this.closed = 1008;
      return;
    }
    if (msg.type === "away") this.pose = null;
    if (!["travel", "away", "pose"].includes(msg.type)) return;
    const verdict = this.rules.judge(this.guard, msg, now);
    if (verdict.reject) {
      this.rejected++;
      if (this.rules.strike(this.guard, now)) this.closed = 4004;
    } else if (verdict.pose) {
      this.pose = verdict.pose;
      this.accepted++;
    }
  }
}

// a player: the game's frames, a client publisher and a socket to a seat with
// a repeating 40-260 ms latency pattern (and the odd 900 ms spike).
export class Player {
  constructor(rules, Publisher, at = 0, guard) {
    this.rules = rules;
    this.Publisher = Publisher;
    this.t = at;
    this.sent = [];
    this.queue = [];
    this.n = 0;
    this.connect(guard);
  }

  // a new socket (first join, renewal or a reconnect after a hidden tab).
  connect(guard = this.seat?.guard) {
    this.flush(Infinity);
    this.seat = new Seat(this.rules, guard ?? this.rules.freshGuard());
    this.publisher ??= new this.Publisher();
    this.publisher.welcome();
  }

  // a reload: a new page, so a new publisher, on the relay's remembered guard.
  reload() {
    this.publisher = null;
    this.connect();
  }

  flush(until) {
    while (this.queue.length && this.queue[0].at <= until) {
      const { msg, at } = this.queue.shift();
      this.seat?.receive(msg, at);
    }
  }

  send(msg, stalled) {
    if (stalled || this.seat.closed) return false;
    const latency = [40, 90, 60, 260, 120, 45, 900][this.n++ % 7];
    const at = Math.max(this.queue.at(-1)?.at ?? 0, this.t + latency);
    this.queue.push({ msg, at });
    this.sent.push(msg.type === "travel" ? "travel:" + msg.reason : msg.type);
    return true;
  }

  // one game frame. local: the street pose or null; riding: { kind, at } or null.
  frame(local, riding = null, { interval = 1500, stalled = false } = {}) {
    this.flush(this.t);
    this.publisher.frame(local, this.t, riding, interval, msg => this.send(msg, stalled));
    this.t += frameMs;
  }

  // the tab or the game stops drawing: no frames at all.
  idle(ms) {
    this.t += ms;
    this.flush(this.t);
  }

  // the relay hears an away from the socket itself (a hidden tab).
  away() {
    this.send({ type: "away" });
  }

  settle() {
    this.idle(2000);
    return { closed: this.seat.closed, strikes: this.seat.guard.strikes.length, rejected: this.seat.rejected };
  }
}

// ---- motion helpers ---------------------------------------------------------

const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// drive (or walk) from a to b at speed m/s. pose(x, z) builds each frame.
export function travel(player, a, b, speed, pose, options) {
  const frames = Math.max(1, Math.ceil((dist(a, b) / speed) * 60));
  for (let i = 1; i <= frames; i++) {
    const t = i / frames;
    player.frame(pose(lerp(a[0], b[0], t), lerp(a[1], b[1], t)), null, options);
  }
}
export const drive = (p, a, b, speed = 25, extra = {}, options) =>
  travel(p, a, b, speed, (x, z) => street(x, z, extra), options);
// walking, with the car parked where it was.
export const walk = (p, a, b, car, speed = 1.6) =>
  travel(p, a, b, speed, (x, z) => street(x, z, { walking: true, carX: car[0], carZ: car[1], vehicle: "sedan" }));
// standing still for a while (the same pose, so nothing is resent).
export function hold(p, local, riding, seconds, options) {
  for (let i = 0; i < seconds * 60; i++) p.frame(local, riding, options);
}
// riding: no street pose, only where the rider is. speed in m/s of game time.
export function ride(p, kind, a, b, speed, options = {}) {
  const frames = Math.max(1, Math.ceil((dist(a, b) / speed) * 60));
  for (let i = 1; i <= frames; i++) {
    const t = i / frames;
    const stalled = options.stall && i / 60 > options.stall[0] && i / 60 < options.stall[1];
    p.frame(null, { kind, at: { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t) } }, { stalled });
  }
}

// ---- the journeys -------------------------------------------------------------

// gulshan 1, banani, the hatirjheel jetties, a metro station and the airport,
// in the game's local metres (x south, z west of gulshan 1).
const gulshan = [-1280, 185];

export const journeys = {
  "drive a sedan and a rickshaw at their top speeds"(p) {
    drive(p, gulshan, [-1280, 3185], 70);
    drive(p, [-1280, 3185], [-1280, 3485], 5, { vehicle: "rickshaw", speed: 5 });
  },

  "park, walk 700 m from the car and back"(p) {
    drive(p, gulshan, [-1000, 185], 20);
    const car = [-1000, 185];
    walk(p, car, [-300, 185], car);
    hold(p, street(-300, 185, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 20);
    walk(p, [-300, 185], car, car);
  },

  "get out on foot, swap cars in the garage, park and drive off"(p) {
    drive(p, gulshan, [-1100, 185], 15);
    walk(p, [-1100, 185], [-1090, 190], [-1100, 185]);
    walk(p, [-1090, 190], [-1100, 186], [-1100, 185]);
    // the garage swaps the car where it stands.
    hold(p, street(-1100, 185, { vehicle: "rickshaw", speed: 0 }), null, 2);
    hold(p, street(-1100, 185, { vehicle: "cng", speed: 0 }), null, 2);
    drive(p, [-1100, 185], [-1100, 600], 11, { vehicle: "cng", speed: 11 });
    hold(p, street(-1100, 600, { vehicle: "cng", speed: 0 }), null, 30);
  },

  "hail a cng 300 m from the car, fast-forward ×2 and ×4, get off 3 km away"(p) {
    const car = [-1280, 185];
    drive(p, [-1600, 185], car, 15);
    walk(p, car, [-1280, 485], car);
    // talking and haggling beside the cng, then boarding.
    hold(p, street(-1280, 485, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 8);
    hold(p, null, { kind: "cng", at: { x: -1281, z: 486 } }, 3);
    ride(p, "cng", [-1281, 486], [-1281, 700], 11);
    ride(p, "cng", [-1281, 700], [-1281, 1200], 22);
    ride(p, "cng", [-1281, 1200], [-1281, 3500], 44);
    // off at the kerb beside the cng, the car parked 3 km behind.
    hold(p, street(-1279.4, 3500, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 6);
    walk(p, [-1279.4, 3500], [-1250, 3520], car);
  },

  "hail a rickshaw on ×4 and stop it early"(p) {
    const car = [-1280, 185];
    walk(p, car, [-1180, 185], car);
    hold(p, null, { kind: "rickshaw", at: { x: -1180, z: 186 } }, 3);
    ride(p, "rickshaw", [-1180, 186], [-1180, 2400], 18.4);
    hold(p, street(-1178.4, 2400, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 6);
  },

  "a ×4 cng ride through a 10 s network stall"(p) {
    const car = [-1280, 185];
    walk(p, car, [-1280, 230], car);
    hold(p, null, { kind: "cng", at: { x: -1280, z: 231 } }, 3);
    ride(p, "cng", [-1280, 231], [-1280, 4000], 44, { stall: [20, 30] });
    hold(p, street(-1278.4, 4000, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 5);
  },

  "ride the water taxi: park at the jetty, ride 2 km, step ashore"(p) {
    // driving up to the jetty, the car is parked at the kerb and the player waits on foot.
    drive(p, [-1500, -900], [-1450, -900], 10);
    const kerb = [-1440, -905];
    hold(p, null, { kind: "water", at: { x: -1430, z: -910 } }, 16);
    ride(p, "water", [-1430, -910], [-1300, -2900], 6.2);
    // the ride closes before the walk journey lands: a few frames of the old pose.
    hold(p, street(kerb[0], kerb[1], { walking: true, carX: kerb[0] + 2.2, carZ: kerb[1], speed: 0 }), null, 0.05);
    hold(p, street(-1310, -2890, { walking: true, carX: -1307.8, carZ: -2890, speed: 0 }), null, 5);
    walk(p, [-1310, -2890], [-1330, -2860], [-1307.8, -2890]);
  },

  "walk 350 m to an mrt station, ride through a 30 s tunnel, take the stairs down"(p) {
    const car = [-4000, 2000];
    drive(p, [-4300, 2000], car, 20);
    walk(p, car, [-4000, 2350], car);
    hold(p, null, { kind: "metro", at: { x: -3990, z: 2360 } }, 20);
    ride(p, "metro", [-3990, 2360], [-6000, 2360], 15);
    // underground: the city shows no rider.
    hold(p, null, null, 30);
    ride(p, "metro", [-6450, 2360], [-8000, 2360], 15);
    hold(p, street(-4000, 2350, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 0.05);
    hold(p, street(-8010, 2400, { walking: true, carX: -8007.8, carZ: 2400, speed: 0 }), null, 5);
  },

  "take a bus from its stop and get off three stops on"(p) {
    drive(p, [-2000, 500], [-2000, 800], 12);
    hold(p, null, { kind: "bus", at: { x: -2003, z: 805 } }, 25);
    ride(p, "bus", [-2003, 805], [-2003, 2400], 7);
    hold(p, street(-2000, 800, { speed: 0 }), null, 0.05);
    hold(p, street(-2006, 2405, { walking: true, carX: -2003.8, carZ: 2405, speed: 0 }), null, 5);
  },

  "fly for two minutes and land 5 km away on foot"(p) {
    drive(p, [-7000, -800], [-7200, -800], 10);
    walk(p, [-7200, -800], [-7210, -800], [-7200, -800]);
    // flying: no street pose, nothing riding.
    hold(p, null, null, 120);
    hold(p, street(-2210, -800, { walking: true, carX: -2207.8, carZ: -800, speed: 0 }), null, 3);
    walk(p, [-2210, -800], [-2200, -790], [-2207.8, -800]);
  },

  "restart back to the start after a crash"(p) {
    drive(p, [-1280, 3185], [-1280, 4185], 40);
    hold(p, street(-1280, 185, { speed: 0 }), null, 2);
    drive(p, [-1280, 185], [-1280, 385], 20);
  },

  "reload the page on a ?start= link elsewhere within two minutes"(p) {
    drive(p, gulshan, [-1280, 385], 20);
    p.idle(20_000);
    p.reload();
    hold(p, street(-6500, 4000, { speed: 0 }), null, 2);
    drive(p, [-6500, 4000], [-6500, 4300], 20);
  },

  "hide the tab for a minute mid-drive"(p) {
    drive(p, gulshan, [-1280, 385], 20);
    p.away();
    p.idle(15_000);
    // the client hangs up after 15 s and reconnects when the tab returns.
    p.idle(45_000);
    p.connect();
    drive(p, [-1280, 385], [-1280, 585], 20);
  },

  "renew the socket in the middle of a hired ride"(p) {
    const car = [-1280, 185];
    walk(p, car, [-1280, 200], car);
    hold(p, null, { kind: "cng", at: { x: -1280, z: 201 } }, 3);
    ride(p, "cng", [-1280, 201], [-1280, 1500], 44);
    p.connect();
    ride(p, "cng", [-1280, 1500], [-1280, 2600], 44);
    hold(p, street(-1278.4, 2600, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 5);
  },

  "pause five times in a minute, then hail a cng and get off"(p) {
    const car = [-1280, 185];
    for (let i = 0; i < 5; i++) {
      drive(p, [-1280, 185 + i * 20], [-1280, 205 + i * 20], 10);
      hold(p, null, null, 4);
    }
    drive(p, [-1280, 285], car, 10);
    walk(p, car, [-1180, 185], car);
    hold(p, null, { kind: "cng", at: { x: -1180, z: 186 } }, 3);
    ride(p, "cng", [-1180, 186], [-1180, 1600], 44);
    hold(p, street(-1178.4, 1600, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 5);
  },

  "water taxi, then a hired cng on ×4, off far from the car"(p) {
    journeys["ride the water taxi: park at the jetty, ride 2 km, step ashore"](p);
    const car = [-1307.8, -2890];
    walk(p, [-1330, -2860], [-1330, -2800], car);
    hold(p, null, { kind: "cng", at: { x: -1330, z: -2799 } }, 3);
    ride(p, "cng", [-1330, -2799], [-1330, 1000], 44);
    hold(p, street(-1328.4, 1000, { walking: true, carX: car[0], carZ: car[1], speed: 0 }), null, 5);
    walk(p, [-1328.4, 1000], [-1300, 1040], car);
  },
};
