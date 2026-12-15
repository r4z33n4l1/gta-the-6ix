// the build folder owns its assets, exact id, caches and saves. city data is
// selected explicitly so no other region's rasters or routes enter the package.
import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { geography } from "./region.mjs";
import { $ } from "bun";
import { DHAKA, SHARED_TEXT, auditDhaka, stageDhakaMedia } from "./dhaka.mjs";

export async function stageGame(repo, root, city) {
  const source = (file) => join(repo, "scene", city, file);
  const dhaka = city === "dhaka";
  const put = (file, data) => writeFile(join(root, file), data);
  const copy = (from, to) => copyFile(from, join(root, to));
  await mkdir(join(root, "logic/tests"), { recursive: true });
  await copy(join(import.meta.dir, "tests.rs"), "logic/tests/journey.rs");
  const { start, heading } = await import(source("courses.js"));
  const [key, title] = {
    beirut: ["beirut-drive", "Beirut Drive"],
    dubai: ["dubai-drive", "Dubai Drive"],
    nyc: ["midtown-drive", "Midtown Drive"],
    sf: ["sf-drive", "San Francisco Drive"],
    dhaka: [DHAKA.key, DHAKA.title],
  }[city];
  const place = { key, title, start, heading, leftHandTraffic: dhaka || undefined };
  assert.ok(root.endsWith("/" + place.key));
  assert.ok(place.start.length === 2 && [...place.start, place.heading].every(Number.isFinite));
  const { version, host } = await Bun.file(join(repo, "app.json")).json();
  const name = place.title;
  const app = { id: "com.exact." + place.key, name };
  host.web.head.push({ link: { rel: "stylesheet", href: "./deck/atlas.css" } });
  // dhaka's own styles load after the shared ones. the scripts stay the standard city.js.
  if (dhaka) {
    host.web.head.push({ link: { rel: "stylesheet", href: "./deck/dhaka.css" } });
    assert.ok(!JSON.stringify(host).includes("observe"), "dhaka ships without observe");
  }
  await put("app.json", JSON.stringify({ name, app, version, host }, null, 2));
  await put(
    "app.test.contract",
    `test "drive opens in ${city}"
  expect tree has "world"
  expect tree has "restart"
  expect tree has "interact"
  expect tree has "speed"
  expect tree has "plane"
`,
  );
  for (const file of ["exact.mjs", "scene/collisions.mjs", "scene/airspace.mjs"])
    await copy(join(repo, file), file);
  const contract = (await readFile(join(repo, "app.contract"), "utf8"))
    .replace("Fly Porter from Billy Bishop", "Select turboprop")
    .replace("Fly Air Canada from Pearson", "Select jet")
    .replace('text "YTZ"', 'text "Prop"')
    .replace('text "YYZ"', 'text "Jet"');
  await put("app.contract", contract);
  for (const name of await readdir(join(repo, "logic/src"))) {
    if (!name.endsWith(".rs") || ["location.rs", "airspace.rs", "airports.rs", "district.rs"].includes(name))
      continue;
    await copy(join(repo, "logic/src", name), "logic/src/" + name);
  }
  for (const name of await readdir(join(repo, "deck"))) {
    if (!/\.(js|css|txt)$/.test(name) || name === "location.js") continue;
    if (dhaka && name.endsWith(".txt") && !SHARED_TEXT.includes(name)) continue;
    await copy(join(repo, "deck", name), "deck/" + name);
  }
  // the district loader's draco decoder, used when a build compresses its model.
  await cp(join(repo, "deck/draco"), join(root, "deck/draco"), { recursive: true });
  if (dhaka) await stageDhakaMedia(repo, root);
  else {
    await cp(join(repo, "deck/materials"), join(root, "deck/materials"), { recursive: true });
    await cp(join(repo, "deck/mobile"), join(root, "deck/mobile"), { recursive: true });
    await cp(join(repo, "deck/radio"), join(root, "deck/radio"), { recursive: true });
    await cp(join(repo, "deck/ambience"), join(root, "deck/ambience"), { recursive: true });
    for (const name of ["realistic-modern-car.glb", "red-crossover-suv.glb", "vector-gt.glb"])
      await copy(join(repo, "deck", name), "deck/" + name);
  }
  for (const name of await readdir(join(import.meta.dir, "world")))
    if (/\.(js|css)$/.test(name)) await copy(join(import.meta.dir, "world", name), "deck/" + name);
  for (const name of ["location.js", "courses.js", "signs.js"]) await copy(source(name), "deck/" + name);
  // a city may supply a raised road simulation. the renderer and rust read
  // the same sampled cross sections so the tyres stay on the visible deck.
  if (await Bun.file(source("bridge-tests.rs")).exists())
    await copy(source("bridge-tests.rs"), "logic/src/bridge-tests.rs");
  if (await Bun.file(source("gardiner.rs")).exists())
    await copy(source("gardiner.rs"), "logic/src/gardiner.rs");
  // a city with simulated lakes and rivers ships the same numbers to rust as to
  // its deck (scene/dhaka/water/areas.mjs), and their tests.
  if (await Bun.file(source("water-data.rs")).exists())
    await copy(source("water-data.rs"), "logic/src/water_data.rs");
  if (await Bun.file(source("water-tests.rs")).exists()) {
    await copy(source("water-tests.rs"), "logic/tests/water.rs");
    await copy(source("water/parity.csv"), "logic/tests/water-parity.csv");
  }
  // dhaka's noka physics, the rust twin of its deck/noka-physics.js, and its waters.
  for (const file of ["noka.rs", "noka_water.rs"])
    if (await Bun.file(source(file)).exists()) await copy(source(file), "logic/src/" + file);
  const extras = await readdir(source("deck")).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  // city extras are copied last, so they replace shared files of the same name.
  const staged = dhaka ? /\.(js|bin|css|woff2|txt)$|^stores\.json$/ : /\.(js|bin)$/;
  for (const name of extras) {
    if (staged.test(name)) await copy(source("deck/" + name), "deck/" + name);
    if (name.endsWith(".bin")) await copy(source("deck/" + name), "logic/src/" + name);
  }
  if (dhaka) assert.ok(extras.includes("dhaka.css"), "Missing Dhaka stylesheet");
  await copy(join(import.meta.dir, "../lebanon/terrain.js"), "deck/terrain.js");
  const credits = [
    ...(dhaka ? [source("deck/dhaka-bangla-OFL.txt")] : [join(import.meta.dir, "activity/README.md")]),
    source(city === "nyc" ? "README.md" : "README-sources.md"),
    source(city === "nyc" ? "region/README.md" : "region/README-sources.md"),
  ];
  if (city === "beirut") {
    credits.push(join(import.meta.dir, "../lebanon/README-sources.md"));
    // remove obsolete flight artwork and the old two-scene mode from the build cache.
    for (const name of [
      "beirut-houses.bin",
      "cedar.js",
      "chart.js",
      "chart.css",
      "cruise.js",
      "flight.js",
      "flight.css",
      "lebanon-border.json",
      "lebanon-color.webp",
      "lebanon-height.bin",
      "terrain-sources.txt",
    ])
      await rm(join(root, "deck", name), { force: true });
  }
  await put(
    "deck/map-sources.txt",
    (await Promise.all(credits.map((file) => readFile(file, "utf8")))).join("\n\n"),
  );
  await geography(city, root, source, place);
  await $`bun scene/airspace.mjs --regional`.cwd(root);
  if (dhaka) {
    const { problems } = await auditDhaka(root, new Set(extras.filter((name) => name.endsWith(".woff2"))));
    if (problems.length) throw Error("Dhaka build holds assets it must not ship:\n" + problems.join("\n"));
  }
}
