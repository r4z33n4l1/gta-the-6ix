// stage independent games with one current source for driving and flight.
import { copyFile, mkdir, mkdtemp, readdir, realpath, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stageGame } from "./game.mjs";

const [city, phase] = process.argv.slice(2);
if (!["beirut", "dubai", "sf", "dhaka"].includes(city)) throw Error("Expected beirut, dubai, sf or dhaka");
const repo = resolve(import.meta.dir, "../..");
process.chdir(repo);
const base = resolve(process.env.DRIVE_BUILDS || "/Volumes/Exact/cache/build");
await mkdir(base, { recursive: true });
const root = join(await realpath(base), city + "-drive");
for (const dir of ["", "deck", "logic", "logic/src", "scene", "scene/geography"]) {
  const path = join(root, dir);
  await mkdir(path, { recursive: true });
  if ((await realpath(path)) !== path) throw Error("City folders must be independent: " + path);
}
const source = (file) => join(repo, "scene", city, file);
const put = (file, data) => writeFile(join(root, file), data);
const copy = (from, to) => copyFile(from, join(root, to));
const read = (path) => readFile(join(repo, path), "utf8");
function replace(text, find, value) {
  if (find instanceof RegExp ? !find.test(text) : !text.includes(find))
    throw Error("Unexpected engine template: " + find);
  return text.replace(find, value);
}

// The finely simplified core in survey metres (south, east); other cities keep the shared one.
// Dhaka's covers Gulshan 1 and 2, Gulshan Avenue, Road 69, Banani Road 11,
// Kemal Ataturk Avenue and Gulshan Lake (+1.27 MB Draco over the older box).
const cores = { dhaka: "box(-2850, -1800, 650, 1350)" };

// dhaka's landmark models own their ground: the district build drops the
// mapped ways they replace, carves generic buildings out of their plots and
// collides with the solids and bollards the models publish (world x, z).
async function landmarkPlan() {
  const stage = await mkdtemp(join(tmpdir(), "dhaka-plan-"));
  try {
    await copyFile(join(repo, "deck/three.js"), join(stage, "three.js"));
    for (const file of (await readdir(source("deck"))).filter((f) => /^landmarks.*\.js$/.test(f)))
      await copyFile(source("deck/" + file), join(stage, file));
    const { sites, RAISED_ROADS } = await import(join(stage, "landmarks.js"));
    return {
      osm: [...new Set(sites.flatMap((site) => site.osm ?? []))],
      sites: sites
        .filter((site) => site.collision)
        .map(({ id, collision }) => ({ id, ...collision })),
      // the raised road decks drawn by landmarks.js. the district leaves the
      // street under them out, so the deck is the only road there.
      decks: sites
        .filter((site) => site.group === "Hatirjheel bridges" && RAISED_ROADS[site.id])
        .map(({ id, line, width }) => ({ id, line, width })),
    };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

const planned = `PLAN_PATH = SOURCE / "geography/landmark-plan.json"
PLAN = json.loads(PLAN_PATH.read_text()) if PLAN_PATH.exists() else {"osm": [], "sites": []}
landmarks = set(PLAN["osm"])
DECKS = PLAN.get("decks", [])`;

if (phase === "geometry") {
  let district = replace(
    await read("scene/district.py"),
    /midtown = os\.environ[\s\S]*?def parts\(/,
    `from geography import layout
midtown = True
ROOT = SOURCE.parent
data = json.loads((SOURCE / "survey.json").read_text())
features = {}
area = box(*data["bounds"])
core = ${cores[city] ?? "box(-1250, -3200, 1100, 1600)"}
extent = area.buffer(95, join_style="mitre")
${city === "dhaka" ? planned : "landmarks = set()"}


def parts(`,
  );
  district = replace(
    replace(district, "parts(area.intersection(lake))", "layout.water_faces(area.intersection(lake))"),
    "lake = reserved = Polygon()",
    "lake = layout.coast(data, roadway)\n    reserved = Polygon()",
  );
  if (city === "dhaka") {
    // plan rings are world (south, west); the district works in (south, east).
    district = replace(
      district,
      "    reserved = Polygon()\n    special = []",
      `    special = [
        Polygon([(x, -z) for x, z in ring]).buffer(0)
        for site in PLAN["sites"]
        for ring in site["solids"]
    ]
    reserved = union_all(
        [Polygon([(x, -z) for x, z in site["plot"]]).buffer(0) for site in PLAN["sites"]]
    )`,
    );
    district = replace(
      district,
      "\nobstacles = []\n",
      '\nobstacles = [list(b) for site in PLAN["sites"] for b in site["bollards"]]\n',
    );
    await put("scene/geography/landmark-plan.json", JSON.stringify(await landmarkPlan()));
  }
  await put("scene/district.py", district);
  const build = (await read("scene/build.py")).replaceAll("from nyc", "from geography");
  await put(
    "scene/build.py",
    replace(
      build,
      'signs.update({name: "nyroad_" + name for name, *_ in city.roads})',
      "signs.update(city.layout.labels(city.roads))",
    ),
  );
  await put(
    "scene/geography/street.py",
    replace(await read("scene/nyc/layout.py"), 'not name.endswith("Street")', "not name or width < 6"),
  );
  await put("scene/geography/setbacks.py", await read("scene/nyc/setbacks.py"));
  for (const file of ["area.py", "footways.py", "storefronts.py"])
    await put("scene/" + file, await read("scene/" + file));
  await copy(source(city + ".json"), "scene/survey.json");
  await copy(join(import.meta.dir, "layout.py"), "scene/geography/layout.py");
  if (await Bun.file(source("landmarks.py")).exists())
    await copy(source("landmarks.py"), "scene/geography/landmarks.py");
  // dhaka's facade kit, its streetscape and the openstreetmap tags it reads.
  if (await Bun.file(source("facades.py")).exists()) {
    for (const file of ["facades.py", "streetscape.py", "facade-tags.json"])
      if (await Bun.file(source(file)).exists()) await copy(source(file), "scene/geography/" + file);
  }
}

if (phase === "app") await stageGame(repo, root, city);
