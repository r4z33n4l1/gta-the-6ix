// read only the manifests. no game input, save data or authentication needed.
import assert from "node:assert/strict";

const builds = [
  [8765, "toronto-drive"],
  [8775, "midtown-drive"],
  [8785, "beirut-drive"],
  [8795, "dubai-drive"],
  [8805, "sf-drive"],
  ...(process.argv.includes("--dhaka") ? [[8815, "dhaka-drive"]] : []),
];
const hashes = new Map();
for (const [port, name] of builds) {
  const base = "http://127.0.0.1:" + port;
  const release = await (await fetch(base + "/exact.json")).json();
  assert.equal(release.app.id, "com.exact." + name);
  const { assets } = await (await fetch(base + "/assets.json")).json();
  const includes = (pattern) => assets.some((asset) => pattern.test(asset.name));
  assert.equal(includes(/\/(?:beirut-|lebanon-)/), name === "beirut-drive");
  assert.equal(includes(/\/(?:subway|streetcars|region|airports)\.json$/), name === "toronto-drive");
  if (name === "dhaka-drive") {
    assert.ok(includes(/\/dhaka-bangla-700\.woff2$/));
    assert.ok(includes(/\/fleet\.js$/));
    assert.ok(!includes(/\/(?:radio|ambience)\/|vector-gt\.glb$/));
  }
  const regional = name !== "toronto-drive";
  assert.equal(includes(/\/toronto-lamps\.bin$/), !regional);
  assert.ok(includes(/\/aerial-lights\.js$/));
  assert.ok(includes(/\/night-windows\.js$/));
  for (const file of [
    "street-lights.js",
    "lamp-layout.js",
    "world.json.gz",
    "world.webp",
    "world.bin",
    "region-profile.json",
  ])
    assert.equal(
      assets.some((asset) => asset.name === "deck/" + file),
      regional,
    );
  for (const file of [
    "bremner.glb",
    "district.json",
    "footways.json",
    "location.js",
    ...(regional ? ["world.json.gz", "world.webp", "world.bin"] : []),
  ]) {
    const item = assets.find((entry) => entry.name === "deck/" + file);
    assert.ok(item?.bytes, name + " missing " + file);
    assert.ok(!hashes.has(item.sha256), name + " shares " + file + " with " + hashes.get(item.sha256));
    hashes.set(item.sha256, name);
  }
  console.log(release.app.name, base, release.app.id);
}
