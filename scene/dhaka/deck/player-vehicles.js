// the player's cng auto rickshaw and pedal rickshaw, built from the same
// procedural traffic models as the street fleet (fleet.js) so they match the
// city. vehicle.js asks for these by id; the simulation gives each its own
// handling in logic/src/powertrain.rs.
import * as T from "./three.js";
import { cng, cngGeometry, cngPalettes, rickshaw, rickshawGeometry, rickshawPalettes, solidWheel, spokedWheel } from "./fleet.js";

// garage rows: id, name, kind, note and a garage finish (the models keep their own paint).
export const playerVehicles = [
  ["cng", "CNG auto rickshaw", "Three-wheeler", "Green cage, 70 km/h flat out, turns on a coin", "#158577"],
  ["rickshaw", "Cycle rickshaw", "Pedal rickshaw", "Side roads only, about 22 km/h, wades through floods", "#dc283a"],
];

let shared;
function materials() {
  shared ??= {
    body: new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.66, metalness: 0.04, side: T.DoubleSide }),
    metal: new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0.35 }),
  };
  return shared;
}

function lamps(body, z, y, width) {
  const lights = new T.MeshStandardMaterial({ color: 0x5a0a0a, emissive: 0xff2a1a, emissiveIntensity: 0.65 });
  for (const side of [-1, 1]) {
    const lamp = new T.Mesh(new T.BoxGeometry(0.12, 0.07, 0.03), lights);
    lamp.position.set(side * width, y, z);
    body.add(lamp);
  }
  return lights;
}

function wheel(geometry, material, [x, y, z]) {
  const pivot = new T.Object3D();
  pivot.position.set(x, y, z);
  const mesh = new T.Mesh(geometry, material);
  mesh.castShadow = true;
  pivot.add(mesh);
  return pivot;
}

// vehicle.js reads body, wheels, paint.color, lights.emissiveIntensity and radius.
// every direct child of body is a mesh, as its crumple pass expects.
function autoRickshaw(tag) {
  const { body: skin, metal } = materials();
  const body = new T.Object3D();
  const shell = new T.Mesh(cng(cngPalettes[0]), skin);
  shell.castShadow = shell.receiveShadow = true;
  body.add(shell);
  const { radius: R, front, rear, track } = cngGeometry;
  const tyre = solidWheel(R, 0.12, 0xc9ccd1);
  const wheels = [wheel(tyre, metal, [0, R, front]), wheel(tyre, metal, [-track, R, rear]), wheel(tyre, metal, [track, R, rear])];
  tag.position.set(0, 0.62, -1.43);
  tag.rotation.set(0, Math.PI, 0);
  tag.scale.setScalar(1);
  body.add(tag);
  return { body, wheels, paint: { color: new T.Color() }, lights: lamps(body, -1.4, 0.82, 0.5), radius: R };
}

function pedalRickshaw(tag) {
  const { body: skin, metal } = materials();
  const body = new T.Object3D();
  const frame = new T.Mesh(rickshaw(rickshawPalettes[0], 1, true), skin);
  frame.castShadow = frame.receiveShadow = true;
  body.add(frame);
  const { radius: R, front, rear, track } = rickshawGeometry;
  const spokes = spokedWheel(R);
  const wheels = [wheel(spokes, metal, [0, R, front]), wheel(spokes, metal, [-track, R, rear]), wheel(spokes, metal, [track, R, rear])];
  // rickshaws carry a painted city licence plate on the back.
  tag.position.set(0, 0.55, rear - 0.12);
  tag.rotation.set(0, Math.PI, 0);
  tag.scale.setScalar(0.8);
  body.add(tag);
  return { body, wheels, paint: { color: new T.Color() }, lights: lamps(body, rear - 0.1, 0.45, 0.33), radius: R };
}

export const playerModels = { cng: autoRickshaw, rickshaw: pedalRickshaw };
