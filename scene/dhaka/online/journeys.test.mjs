import { expect, test } from "bun:test";
import { Publisher } from "../deck/dhaka-online-rate.js";
import { freshGuard, judge, strike } from "./plausibility.js";
import { drive, journeys, Player, ride, street, walk } from "./journeys.mjs";

const rules = { judge, strike, freshGuard };
const player = () => new Player(rules, Publisher);

// every legitimate journey, replayed message by message: connected, no strikes.
for (const [name, journey] of Object.entries(journeys)) {
  test("journey: " + name, () => {
    const p = player();
    journey(p);
    expect(p.settle()).toEqual({ closed: null, strikes: 0, rejected: 0 });
    // the relay ended up where the player is.
    expect(p.seat.pose ?? p.seat.guard.last).toBeTruthy();
  });
}

test("each jump is announced before the pose that makes it", () => {
  const p = player();
  journeys["hail a cng 300 m from the car, fast-forward ×2 and ×4, get off 3 km away"](p);
  // the welcome, boarding and getting off. nothing else spends the ration.
  expect(p.sent.filter(m => m.startsWith("travel"))).toEqual(["travel:resume", "travel:cng", "travel:cng"]);
  const q = player();
  journeys["ride the water taxi: park at the jetty, ride 2 km, step ashore"](q);
  // the water taxi is shared as a boat; the walk journey lands a frame later.
  expect(q.sent.filter(m => m.startsWith("travel"))).toEqual(["travel:resume", "travel:boat", "travel:boat", "travel:restart"]);
});

test("a rider is shown on the boat, not withdrawn as away", () => {
  const p = player();
  drive(p, [-1500, -900], [-1450, -900], 10);
  ride(p, "water", [-1430, -910], [-1300, -1500], 6.2);
  expect(p.settle().strikes).toBe(0);
  expect(p.seat.pose.travel).toBe("boat");
});

// ---- what must still be refused -------------------------------------------------

// a modified client sending raw messages on a fixed clock.
function raw(messages, every = 300) {
  const p = player();
  let t = 0;
  for (const msg of messages) {
    if (p.seat.closed) break;
    p.seat.receive(msg, t);
    t += every;
  }
  return p.seat;
}
const pose = (x, z = 185, extra) => ({ type: "pose", pose: street(x, z, extra) });

test("a teleport without a notice is struck, and repeated ones disconnect", () => {
  const seat = raw([pose(-1280), ...Array.from({ length: 40 }, (_, i) => pose(-1280 + 3000 * (1 + (i % 2))))]);
  expect(seat.closed).toBe(4004);
});

test("a speed hack is struck at every kind's own limit", () => {
  for (const extra of [{}, { vehicle: "rickshaw" }, { vehicle: "cng" }, { walking: true }]) {
    const seat = raw(Array.from({ length: 60 }, (_, i) => {
      const x = -5000 + i * (extra.vehicle === "rickshaw" || extra.walking ? 30 : extra.vehicle ? 60 : 200);
      return pose(x, 185, extra.walking ? { walking: true, carX: x, carZ: 185 } : extra);
    }));
    expect(seat.closed).toBe(4004);
  }
});

test("a fake ride cannot outrun a fast-forwarded cng", () => {
  const seat = raw([pose(-1280), ...Array.from({ length: 60 }, (_, i) =>
    ({ type: "pose", pose: { travel: "cng", x: -1280, z: 185 + (i + 1) * 120 } }))], 1000);
  expect(seat.closed).toBe(4004);
});

test("notices are rationed: spamming them does not buy endless teleports", () => {
  const spam = Array.from({ length: 30 }, () => ({ type: "travel", reason: "restart" }));
  const jumps = Array.from({ length: 30 }, (_, i) => pose(-1280 + 4000 * ((i % 2) + 1)));
  const seat = raw([pose(-1280), ...spam, ...jumps], 1000);
  expect(seat.closed).toBe(4004);
  // an unknown reason is a modified client.
  expect(raw([pose(-1280), { type: "travel", reason: "warp" }]).rejected).toBe(1);
});

test("boarding a ride far from the player is a teleport", () => {
  const seat = raw([pose(-1280), ...Array.from({ length: 30 }, () =>
    ({ type: "pose", pose: { travel: "boat", x: -1280, z: 3185 } }))], 1000);
  expect(seat.closed).toBe(4004);
});

test("getting off with the car somewhere new is a teleport", () => {
  const seat = raw([
    pose(-1280), pose(-1280, 190, { walking: true, carX: -1280, carZ: 185 }),
    { type: "pose", pose: { travel: "cng", x: -1280, z: 192 } },
    { type: "pose", pose: { travel: "cng", x: -1280, z: 230 } },
    // off at the cng, the car 3 km from both the stop and where it was parked.
    ...Array.from({ length: 30 }, () => pose(-1280, 231, { walking: true, carX: 1700, carZ: 185 })),
  ], 1000);
  expect(seat.closed).toBe(4004);
});

test("after getting off, the parked car still cannot slide", () => {
  const p = player();
  const car = [-1280, 185];
  walk(p, car, [-1280, 200], car);
  ride(p, "cng", [-1280, 201], [-1280, 1500], 44);
  walk(p, [-1278.4, 1500], [-1278.4, 1510], car);
  expect(p.settle().strikes).toBe(0);
  for (let i = 0; i < 20; i++) p.seat.receive(pose(-1278.4, 1510, { walking: true, carX: -1280 + 500 * (i + 1), carZ: 185 }), p.t + i * 1000);
  expect(p.seat.closed).toBe(4004);
});
