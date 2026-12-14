// the cng and pedal rickshaw as player vehicles: garage rows, models built from
// the street fleet, and the gameplay module loading in a staged dhaka deck.
import { afterAll, expect, test } from "bun:test";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { stageDeck } from "./stage-deck.mjs";

const stage = stageDeck("player", "");
for (const file of ["location.js", "courses.js", "signs.js"]) copyFileSync(join(import.meta.dir, file), stage.path(file));
afterAll(stage.dispose);

const T = await import(stage.path("three.js"));
const { place } = await import(stage.path("location.js"));
const { finishes, vehicles } = await import(stage.path("vehicle-options.js"));

test("the garage offers a cng and a pedal rickshaw beside the cars", () => {
  expect(place.garage).toEqual(["sedan", "trail", "cng", "rickshaw"]);
  const offered = [...vehicles, ...place.vehicles].filter(([id]) => place.garage.includes(id));
  expect(offered.map(([id]) => id)).toEqual(place.garage);
  for (const [, name, kind, note, colour] of place.vehicles) {
    expect(name.length).toBeGreaterThan(3);
    expect(kind.length).toBeGreaterThan(3);
    expect(note.length).toBeGreaterThan(10);
    // the garage shows a finish name for the current colour.
    expect(finishes.some(([, c]) => c === colour)).toBe(true);
  }
});

test("each player model has a body of meshes, three wheels and a plate", () => {
  for (const id of ["cng", "rickshaw"]) {
    const tag = new T.Mesh(new T.PlaneGeometry(0.35, 0.175), new T.MeshBasicMaterial());
    const model = place.playerModels[id](tag);
    // vehicle.js crumples every direct child of the body as a mesh.
    for (const child of model.body.children) expect(child.isMesh).toBe(true);
    expect(model.body.children).toContain(tag);
    expect(model.wheels).toHaveLength(3);
    expect(model.wheels.filter((w) => w.position.z > 0)).toHaveLength(1);
    for (const w of model.wheels) expect(w.position.y).toBeCloseTo(model.radius, 5);
    expect(model.radius).toBeGreaterThan(0.15);
    model.paint.color.set("#123456");
    expect(model.lights.emissiveIntensity).toBeGreaterThan(0);
    const box = model.body.children[0].geometry.boundingBox;
    expect(box.max.z - box.min.z).toBeGreaterThan(2);
    expect(box.max.z - box.min.z).toBeLessThan(3.4);
  }
});

test("the gameplay module loads after the place, with no import cycle", async () => {
  const module = await import(stage.path("gameplay.js"));
  expect(typeof module.mountGameplay).toBe("function");
  expect(typeof place.gameplay).toBe("function");
});
