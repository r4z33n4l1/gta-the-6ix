import { afterAll, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { auditDhaka, CARS, DHAKA, stageDhakaMedia } from "../editions/dhaka.mjs";
import { isDraco, isGzip } from "./compress.mjs";

const repo = resolve(import.meta.dir, "../..");
const scratch = await mkdtemp(join(tmpdir(), "dhaka-stage-"));
afterAll(() => rm(scratch, { recursive: true, force: true }));

test("a refresh drops stale recordings, incompatible cars and Toronto credits", async () => {
  const root = join(scratch, "refresh");
  const deck = join(root, "deck");
  for (const folder of ["ambience", "radio", "mobile"]) await mkdir(join(deck, folder), { recursive: true });
  for (const name of ["ambience/crowd.mp3", "radio/track.mp3", "mobile/vector-gt.glb", "vector-gt.glb", "vehicle-credits.txt"])
    await writeFile(join(deck, name), "old");
  await stageDhakaMedia(repo, root);
  expect((await auditDhaka(root)).problems).toEqual([]);
  for (const car of CARS) {
    for (const folder of ["", "mobile"]) expect(Bun.file(join(deck, folder, car)).size).toBeGreaterThan(1000);
  }
  expect(await Bun.file(join(deck, "software-license.txt")).text()).toBe(await Bun.file(join(repo, "LICENSE")).text());
  const landing = await Bun.file(join(deck, "landing/index.html")).text();
  expect(landing).toContain('href="../../"');
  expect(landing).not.toContain('href="/play/"');
  expect(landing).toContain("© OpenStreetMap contributors");
});

test("the staged media audit reports nested media and scripts with excluded branding", async () => {
  const root = join(scratch, "audit");
  await mkdir(join(root, "deck", "mobile"), { recursive: true });
  for (const name of ["clip.mp4", "mobile/unknown.glb", "recording.wav", "old.js", "old.css"])
    await writeFile(join(root, "deck", name), "THE " + "6" + "IX");
  const { problems } = await auditDhaka(root);
  expect(problems).toHaveLength(5);
});

const output = process.env.DHAKA_OUTPUT;
test.skipIf(!output)("the packaged game has its own district, credits, identity and complete offline assets", async () => {
  const site = join(output, "target/web-dist");
  const read = (name) => Bun.file(join(site, name));
  expect((await read("exact.json").json()).app.id).toBe(DHAKA.id);
  const app = await Bun.file(join(output, "app.json")).json();
  expect(app.name).toBe(DHAKA.title);
  expect(JSON.stringify(app)).not.toContain("observe");
  const fonts = new Set(["dhaka-bangla-600.woff2", "dhaka-bangla-700.woff2"]);
  expect((await auditDhaka(site, fonts)).problems).toEqual([]);
  for (const name of [...fonts, "dhaka.css", "fleet.js", "hud.js", "landing/index.html", "landmarks.js",
    "software-license.txt", "vehicle-credits.txt", "dhaka-bangla-OFL.txt", "district.json", "footways.json",
    "world.bin", "world.webp", "world.json.gz", "bremner.glb"]) {
    expect(read("deck/" + name).size, name).toBeGreaterThan(0);
  }
  const hash = async (file) => new Bun.CryptoHasher("sha256").update(await file.bytes()).digest("hex");
  // the build folder keeps the plain model; players download its draco copy.
  const plain = await hash(Bun.file(join(output, "deck/bremner.glb")));
  expect(plain).not.toBe(await hash(Bun.file(join(repo, "deck/bremner.glb"))));
  const served = await read("deck/bremner.glb").bytes();
  expect(isDraco(served)).toBe(true);
  expect(served.byteLength).toBeLessThan(30e6);
  const card = (await read("assets.json").json()).assets.find((asset) => asset.name === "deck/bremner.glb");
  expect(card).toMatchObject({ bytes: served.byteLength, sha256: new Bun.CryptoHasher("sha256").update(served).digest("hex") });
  for (const name of ["draco_wasm_wrapper.js", "draco_decoder.wasm", "draco-license.txt"])
    expect(read("deck/draco/" + name).size, name).toBeGreaterThan(0);
  for (const sky of ["kloofendal_48d_partly_cloudy_puresky", "urban_street_01"])
    expect(isGzip(await read("deck/materials/" + sky + "_hdri.hdr").bytes()), sky).toBe(true);
  const notices = await read("deck/map-sources.txt").text();
  expect(notices).toContain("© OpenStreetMap contributors");
  expect(notices).toContain("SIL Open Font License");
  const profile = await read("deck/region-profile.json").json();
  expect(profile.leftHandTraffic).toBe(true);
});
