// print the landmark model footprints so the regional pack never draws them twice.
// usage: bun scene/dhaka/region/sites.mjs > CACHE/sites.json
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// the deck is staged flat, so stage the module beside the shared three.js.
const root = join(import.meta.dir, "../../..");
const stage = mkdtempSync(join(tmpdir(), "dhaka-sites-"));
try {
  copyFileSync(join(root, "deck/three.js"), join(stage, "three.js"));
  for (const file of ["landmarks.js", "landmarks-city.js"]) copyFileSync(join(import.meta.dir, "../deck", file), join(stage, file));
  const { sites } = await import(join(stage, "landmarks.js"));
  const rows = sites.map(({ id, name, group, kind, osm, x, z, footprint }) => ({ id, name, group, kind, osm, x, z, footprint }));
  console.log(JSON.stringify(rows));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
