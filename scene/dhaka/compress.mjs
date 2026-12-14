// shrink what players download from a finished dhaka web build:
//
//   bun scene/dhaka/compress.mjs <web-dist>
//
// - the district model is draco encoded, 116 mb to about 15. the build folder
//   keeps the plain model that collisions.mjs and airspace.mjs read. the
//   district spans 5.4 km and road paint sits 2 cm above the asphalt, so
//   positions keep 20 bits (5 mm). only ground surfaces carry wide texture
//   coordinates (up to 2800 tiles); 18 bits keeps paving slabs within 1%.
//   the page's DRACOLoader decodes it in workers from deck/draco/.
// - the cars' meshes are draco encoded too. poly haven photographs and the
//   cars' textures are re-encoded as quality 90 jpeg (mozjpeg) at their own
//   size; normal maps keep full chroma. phone copies get the same treatment.
// - the radiance skies are gzipped under the same name; city.js inflates them.
//
// a run records each file it wrote in .dhaka-compressed.json (the site stage
// skips dotfiles) and never encodes its own output again.
import { gzipSync } from "node:zlib";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

export const DRACO = {
  method: "edgebreaker",
  quantizePosition: 20,
  quantizeNormal: 10,
  quantizeTexcoord: 18,
  quantizeColor: 8,
  quantizeGeneric: 12,
};
// a car is a few metres long: 14 bits keeps it within a third of a millimetre.
export const CAR_DRACO = { method: "edgebreaker", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 };
export const JPEG = { quality: 90, mozjpeg: true };
const CARS = ["realistic-modern-car.glb", "red-crossover-suv.glb"];

// true when the glb's json chunk already names the draco extension.
export function isDraco(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))));
  return (json.extensionsUsed ?? []).includes("KHR_draco_mesh_compression");
}

export const isGzip = (bytes) => bytes[0] === 0x1f && bytes[1] === 0x8b;

// the encoders are scene dev dependencies; tests that only inspect a build skip them.
async function tools() {
  const [{ NodeIO }, { ALL_EXTENSIONS }, { draco }, { default: draco3d }, { default: sharp }] = await Promise.all([
    import("@gltf-transform/core"),
    import("@gltf-transform/extensions"),
    import("@gltf-transform/functions"),
    import("draco3dgltf"),
    import("sharp"),
  ]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    "draco3d.encoder": await draco3d.createEncoderModule(),
    "draco3d.decoder": await draco3d.createDecoderModule(),
  });
  return { io, draco, sharp };
}

export async function compressDistrict(input, { io, draco } = {}) {
  ({ io, draco } = io ? { io, draco } : await tools());
  const document = await io.readBinary(input);
  await document.transform(draco(DRACO));
  return io.writeBinary(document);
}

// normal maps carry vectors in their colour channels, so they keep 4:4:4.
export async function compressJpeg(input, sharp, normal) {
  return sharp(input)
    .jpeg({ ...JPEG, chromaSubsampling: normal ? "4:4:4" : "4:2:0" })
    .toBuffer();
}

async function compressCar(input, { io, draco, sharp }) {
  if (isDraco(input)) return input;
  const document = await io.readBinary(input);
  await document.transform(draco(CAR_DRACO));
  for (const texture of document.getRoot().listTextures()) {
    if (texture.getMimeType() !== "image/jpeg") continue;
    const normal = document
      .getRoot()
      .listMaterials()
      .some((material) => material.getNormalTexture() === texture);
    const smaller = await compressJpeg(texture.getImage(), sharp, normal);
    if (smaller.byteLength < texture.getImage().byteLength) texture.setImage(new Uint8Array(smaller));
  }
  return io.writeBinary(document);
}

const sha256 = (bytes) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

export async function compressSite(site, log = console.log) {
  const ledgerFile = Bun.file(join(site, ".dhaka-compressed.json"));
  const ledger = (await ledgerFile.exists()) ? await ledgerFile.json() : {};
  const kit = await tools();
  const jobs = [["deck/bremner.glb", (bytes) => (isDraco(bytes) ? bytes : compressDistrict(bytes, kit))]];
  for (const folder of ["deck/", "deck/mobile/"])
    for (const name of CARS) jobs.push([folder + name, (bytes) => compressCar(bytes, kit)]);
  for (const folder of ["deck/materials/", "deck/materials/mobile/"]) {
    const names = await readdir(join(site, folder)).catch(() => []);
    for (const name of names) {
      if (name.endsWith(".jpg"))
        jobs.push([folder + name, (bytes) => compressJpeg(bytes, kit.sharp, name.includes("_nor_"))]);
      if (name.endsWith(".hdr"))
        jobs.push([folder + name, (bytes) => (isGzip(bytes) ? bytes : gzipSync(bytes, { level: 9 }))]);
    }
  }
  const changed = {};
  let before = 0,
    after = 0;
  for (const [name, encode] of jobs) {
    const file = Bun.file(join(site, name));
    if (!(await file.exists())) continue;
    const bytes = await file.bytes();
    before += bytes.byteLength;
    if (ledger[name] === sha256(bytes)) {
      after += bytes.byteLength;
      continue;
    }
    let output = await encode(bytes);
    // keep the original wherever an encoding does not pay off.
    if (output.byteLength >= bytes.byteLength) output = bytes;
    else await Bun.write(file, output);
    after += output.byteLength;
    ledger[name] = sha256(output);
    changed[name] = { bytes: output.byteLength, sha256: ledger[name] };
  }
  await Bun.write(ledgerFile, JSON.stringify(ledger, null, 1));
  // keep the build's asset index true to the files it now serves.
  const index = Bun.file(join(site, "assets.json"));
  if (Object.keys(changed).length && (await index.exists())) {
    const listed = await index.json();
    for (const card of listed.assets ?? []) if (changed[card.name]) Object.assign(card, changed[card.name]);
    await Bun.write(index, JSON.stringify(listed));
  }
  log(`dhaka downloads ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB (${Object.keys(changed).length} files encoded)`);
  return { before, after, changed };
}

if (import.meta.main) {
  const site = process.argv[2];
  if (!site) throw Error("usage: bun scene/dhaka/compress.mjs <web-dist>");
  await compressSite(site);
}
