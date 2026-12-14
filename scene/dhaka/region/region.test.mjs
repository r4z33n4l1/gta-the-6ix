import { afterAll, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geography } from "../../editions/region.mjs";

// the deck is staged flat, so stage the landmarks beside the shared three.js.
const repo = join(import.meta.dir, "../../..");
const stage = mkdtempSync(join(tmpdir(), "dhaka-region-"));
afterAll(() => rmSync(stage, { recursive: true, force: true }));
copyFileSync(join(repo, "deck/three.js"), join(stage, "three.js"));
for (const file of ["landmarks.js", "landmarks-city.js"]) copyFileSync(join(import.meta.dir, "../deck", file), join(stage, file));
const { landmarkAt } = await import(join(stage, "landmarks.js"));
const world = JSON.parse(
  new TextDecoder().decode(Bun.gunzipSync(await Bun.file(join(import.meta.dir, "world.json.gz")).bytes())),
);

test("no regional building is drawn over a landmark model", () => {
  const hits = world.buildings.filter(([x, z, w, d]) => landmarkAt(x, z, Math.hypot(w, d) / 2));
  expect(hits).toEqual([]);
});

test("the named destinations are present", () => {
  const names = new Set(world.places.map(([name]) => name));
  for (const name of [
    "Gulshan 1 Circle",
    "Banani Road 11",
    "Hatirjheel",
    "Modhubag Bridge",
    "Tejgaon",
    "Dhanmondi",
    "Old Dhaka",
    "Jatiya Sangsad Bhaban",
    "Shaheed Minar",
    "Bashundhara City",
    "Shahjalal International Airport",
  ])
    expect(names.has(name)).toBe(true);
});

test("the shared geography stages the dhaka pack", async () => {
  const root = join(stage, "dhaka-drive");
  mkdirSync(join(root, "deck"), { recursive: true });
  mkdirSync(join(root, "logic/src"), { recursive: true });
  writeFileSync(join(root, "deck/district.json"), JSON.stringify({ bounds: [-2900, -1950, 1550, 1750] }));
  await geography("dhaka", root, (name) => join(import.meta.dir, "..", name), { start: [0, 0], heading: 0 });
  const profile = await Bun.file(join(root, "deck/region-profile.json")).json();
  expect(profile.imageBounds).toEqual(world.bounds);
  expect(profile.cells).toBe(512);
  expect(profile.gates).toHaveLength(1);
  const rust = await Bun.file(join(root, "logic/src/airports.rs")).text();
  expect(rust).toContain("const CELLS: usize = 512;");
});
