// stage independent games with one current source for driving and flight.
import { copyFile, mkdir, realpath, writeFile, readFile } from "node:fs/promises";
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
// Dhaka's covers Gulshan 1 and 2, Banani Road 11 and Gulshan Lake.
const cores = { dhaka: "box(-1800, -1300, 700, 1100)" };

if (phase === "geometry") {
  const district = replace(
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
landmarks = set()


def parts(`,
  );
  await put(
    "scene/district.py",
    replace(
      replace(district, "parts(area.intersection(lake))", "layout.water_faces(area.intersection(lake))"),
      "lake = reserved = Polygon()",
      "lake = layout.coast(data, roadway)\n    reserved = Polygon()",
    ),
  );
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
}

if (phase === "app") await stageGame(repo, root, city);
