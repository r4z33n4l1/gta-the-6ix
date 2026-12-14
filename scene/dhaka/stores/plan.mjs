// the landmark plan the district build uses (scene/editions/stage.mjs), for the
// store collector: osm ways the models replace, and each modelled site's
// footprint, height and plot in world metres (south, west). prints json.
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = join(import.meta.dir, "../../..");
const stage = mkdtempSync(join(tmpdir(), "dhaka-stores-plan-"));
try {
  copyFileSync(join(repo, "deck/three.js"), join(stage, "three.js"));
  for (const file of ["landmarks.js", "landmarks-city.js"]) copyFileSync(join(repo, "scene/dhaka/deck", file), join(stage, file));
  const { sites } = await import(join(stage, "landmarks.js"));
  const plan = {
    osm: [...new Set(sites.flatMap((site) => site.osm ?? []))],
    sites: sites
      .filter((site) => site.footprint?.length >= 3)
      .map(({ id, name, osm, height, footprint, collision }) => ({ id, name, osm: osm ?? [], height, footprint, plot: collision?.plot ?? null })),
  };
  console.log(JSON.stringify(plan));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
