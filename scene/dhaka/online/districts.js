// dhaka's shared city: socket host shards, district cells and the pose filter.
// adapted from the upstream project's hosting/district.js, drive-routing.js and
// drive-rooms.js (MIT, see LICENSE). only the geometry and bounds are dhaka's.
//
// coordinates are the game's local metres: x runs south and z runs west of
// gulshan 1 (scene/dhaka/region/coordinates.py).

import { finishes } from "../../../deck/vehicle-options.js";
import { exitRadius } from "./neighborhood.js";

// the regional atlas, north, east, south, west, plus a little slack for a car
// that overshoots the last road. the detail core covers gulshan and banani.
export const atlas = { x0: -12600, x1: 11600, z0: -9600, z1: 10600 };
export const core = { x0: -2900, x1: 1550, z0: -1950, z1: 1750 };
// about one neighbourhood per core cell (gulshan 1, gulshan 2, banani, the lake)
// and one town per regional cell, where drivers are far apart.
export const coreSize = 1100;
export const regionSize = 3000;

// the free plan bills every durable object rpc as a request, so by default a
// single socket host seats everyone and keeps the districts in its own memory.
// DHAKA_SHARDS=16 restores upstream's sixteen hosts with district objects.
export const shards = 16;
export const hostCap = 56;
// one host seats more, since it never pays for a district round trip.
export const soloHostCap = 160;
export const maxHostCap = 400;
export const viewLimits = { desktop: 31, mobile: 12 };

export function shardCount(env) {
  const n = Number(env?.DHAKA_SHARDS);
  return n === shards ? shards : 1;
}

// the first hex digit of the random guest id picks one of sixteen socket hosts,
// so a refresh, rename or forget always reaches the same host.
export function driveKey(account, count = shards) {
  return count === 1 ? "dhaka:drivers" : "dhaka:drivers:" + account[0].toLowerCase();
}
export const presenceKey = "dhaka:presence";
export const locationHint = "apac";

const inCore = (x, z) => x >= core.x0 && x < core.x1 && z >= core.z0 && z < core.z1;
const coreKey = (i, j) => "dhaka:core:" + i + ":" + j;
const regionKey = (i, j) => "dhaka:region:" + i + ":" + j;
const coreCol = x => Math.floor((x - core.x0) / coreSize);
const coreRow = z => Math.floor((z - core.z0) / coreSize);
const regionCol = x => Math.floor((x - atlas.x0) / regionSize);
const regionRow = z => Math.floor((z - atlas.z0) / regionSize);

// the single district a driver reads their peers from.
export function home(pose) {
  const { x, z } = pose;
  return inCore(x, z) ? coreKey(coreCol(x), coreRow(z)) : regionKey(regionCol(x), regionRow(z));
}

// every district whose cell touches the exit square around a driver (and their
// parked car). anyone within the exit radius lives in one of these cells, so
// both drivers on either side of a boundary see each other before crossing.
export function coverage(pose) {
  const result = new Set();
  function include(x, z) {
    const x0 = x - exitRadius, x1 = x + exitRadius, z0 = z - exitRadius, z1 = z + exitRadius;
    const cx0 = Math.max(x0, core.x0), cx1 = Math.min(x1, core.x1 - 1e-6);
    const cz0 = Math.max(z0, core.z0), cz1 = Math.min(z1, core.z1 - 1e-6);
    const touchesCore = cx0 <= cx1 && cz0 <= cz1;
    if (touchesCore) {
      for (let i = coreCol(cx0); i <= coreCol(cx1); i++) {
        for (let j = coreRow(cz0); j <= coreRow(cz1); j++) result.add(coreKey(i, j));
      }
    }
    // the square reaches outside the core whenever it is not wholly inside it.
    const insideCore = x0 >= core.x0 && x1 < core.x1 && z0 >= core.z0 && z1 < core.z1;
    if (!insideCore) {
      for (let i = regionCol(x0); i <= regionCol(x1); i++) {
        for (let j = regionRow(z0); j <= regionRow(z1); j++) result.add(regionKey(i, j));
      }
    }
  }
  include(pose.x, pose.z);
  if (pose.walking) include(pose.carX, pose.carZ);
  return result;
}

// the dhaka garage: the two cars plus the cng and the pedal rickshaw that
// dhaka/gameplay adds. a peer without a model for a kind draws the sedan.
export const models = new Set(["sedan", "trail", "cng", "rickshaw"]);
// riding a water taxi, the mrt, a bus or a hired cng or rickshaw as a
// passenger, or a noka rowed or hired at a ghat: a marker where the rider is,
// no car.
export const travels = new Set(["boat", "metro", "bus", "cng", "rickshaw", "noka"]);
// how a player on foot can move besides walking: swimming in a lake or river
// (deck/water-physics.js). a swimmer's pose carries swim, their dive.
export const strokes = new Set(["swim"]);
const isPaint = hex => finishes.some(([, color]) => color === hex);
export const inAtlas = (x, z) => x >= atlas.x0 && x <= atlas.x1 && z >= atlas.z0 && z <= atlas.z1;

// keep a pose to what a peer can see: centimetres, milliradians, whole rpm.
// a parked car then repeats the same bytes and the client sends nothing.
const round = (v, step) => Math.round(v / step) * step;
export function quantize(pose) {
  if (pose.travel) return { ...pose, x: round(pose.x, 0.1), z: round(pose.z, 0.1), heading: round(pose.heading, 0.01) };
  const out = { ...pose };
  for (const k of ["x", "z", "carX", "carZ", "roadY"]) out[k] = round(pose[k], 0.01);
  for (const k of ["heading", "carHeading", "steering", "roadPitch"]) out[k] = round(pose[k], 0.001);
  for (const k of ["speed", "slip", "impact", "throttle", "brake"]) out[k] = round(pose[k], 0.01);
  if (pose.swim !== undefined) out.swim = round(pose.swim, 0.01);
  out.rpm = round(pose.rpm, 10);
  // float noise (0.1 + 0.2) must not change the bytes.
  for (const k in out) if (typeof out[k] === "number") out[k] = Number(out[k].toFixed(3));
  return out;
}

// a rider's position on a boat, train or bus. nothing else about them is shared.
export function cleanTravel(value) {
  const { travel, x, z, heading = 0 } = value;
  if (!travels.has(travel) || ![x, z, heading].every(Number.isFinite) || !inAtlas(x, z) || Math.abs(heading) > 1e6) return;
  return { travel, x, z, heading, carX: x, carZ: z, carHeading: heading, walking: false, speed: 0 };
}

// only forward the driving fields. never relay client identity, text, or private game state.
export function cleanPose(value) {
  if (!value || typeof value !== "object") return;
  if (value.travel !== undefined) return cleanTravel(value);
  const {
    x, z, heading, carX, carZ, carHeading, walking, speed, steering, slip,
    impact, rpm, gear, throttle, brake, roadY = 0, roadPitch = 0, vehicle, track, paint, swim,
  } = value;
  if (![x, z, heading, carX, carZ, carHeading, speed, steering, slip, impact,
    rpm, gear, throttle, brake, roadY, roadPitch].every(Number.isFinite)) return;
  if (!inAtlas(x, z) || !inAtlas(carX, carZ)) return;
  if (typeof walking !== "boolean" || (!walking && (x !== carX || z !== carZ))) return;
  // a walker may be anywhere: after a hired ride or a long walk the car stays
  // where it was parked. the motion check (plausibility.js) keeps it there.
  // the elevated expressway and flyovers sit higher than toronto's gardiner.
  if (Math.abs(heading) > 1e6 || Math.abs(carHeading) > 1e6 || Math.abs(speed) > 100 ||
      Math.abs(steering) > 1.01 || [slip, impact, throttle, brake].some(v => v < 0 || v > 1.01) ||
      rpm < 0 || rpm > 12_000 || !Number.isInteger(gear) || gear < -1 || gear > 10 ||
      Math.abs(roadY) > 60 || Math.abs(roadPitch) > 0.5) return;
  if (!models.has(vehicle) || track !== false || !isPaint(paint)) return;
  // a swimmer: on foot, with the dive from 0 (at the surface) to 1.
  if (swim !== undefined && (!walking || !strokes.has("swim") || !Number.isFinite(swim) || swim < 0 || swim > 1)) return;
  return {
    x, z, heading, carX, carZ, carHeading, walking, speed, steering, slip,
    impact, rpm, gear, throttle, brake, roadY, roadPitch, vehicle, track, paint,
    ...(swim === undefined ? {} : { swim }),
  };
}
