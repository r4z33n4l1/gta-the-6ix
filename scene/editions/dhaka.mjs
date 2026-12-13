// dhaka ships only shared code plus independently licensed cc0 media. the
// project's standalone art, audio, video and branding never enter its build.
import { copyFile, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

export const DHAKA = { key: "dhaka-drive", title: "GTA: The Dhaka", port: 8815, id: "com.exact.dhaka-drive" };

// mint cc0 cars. the vector gt is cc by and carries the project's own changes.
export const CARS = ["realistic-modern-car.glb", "red-crossover-suv.glb"];

// poly haven cc0 photographs and environments, desktop and phone sizes.
const POLY_HAVEN = [
  "asphalt_02",
  "concrete_pavement_02",
  "concrete_wall_004",
  "red_brick_03",
  "grass_path_2",
  "tree_small_02",
  "kloofendal_48d_partly_cloudy_puresky",
  "urban_street_01",
];
export const isPolyHaven = (name) =>
  /\.(jpg|hdr)$/.test(name) && POLY_HAVEN.some((asset) => name.startsWith(asset + "_"));

// shared deck text files that are fine to copy. vehicle-credits.txt names the
// vector gt and the 6ix, so dhaka writes its own.
export const SHARED_TEXT = ["exact-license.txt", "three-license.txt"];

const CREDITS = `Sedan and crossover

CC0 1.0, Mint
https://mint.gg/free-3d-models/realistic-modern-car
https://mint.gg/free-3d-models/red-crossover-suv
https://creativecommons.org/publicdomain/zero/1.0/

Road, wall, grass and tree textures and sky environments

CC0 1.0, Poly Haven
${POLY_HAVEN.map((asset) => "https://polyhaven.com/a/" + asset).join("\n")}
https://polyhaven.com/license
`;

// copy the identified cc0 media and nothing else from the toronto deck.
export async function stageDhakaMedia(repo, root) {
  const deck = (path) => join(repo, "deck", path);
  const out = (path) => join(root, "deck", path);
  // a previous build may hold media dhaka must not ship.
  for (const path of ["radio", "ambience", "mobile", "materials", "vector-gt.glb", "vehicle-credits.txt"])
    await rm(out(path), { recursive: true, force: true });
  await mkdir(out("mobile"), { recursive: true });
  await mkdir(out("materials/mobile"), { recursive: true });
  for (const name of CARS) {
    await copyFile(deck(name), out(name));
    await copyFile(deck("mobile/" + name), out("mobile/" + name));
  }
  for (const dir of ["materials", "materials/mobile"])
    for (const name of await readdir(deck(dir)))
      if (isPolyHaven(name)) await copyFile(deck(dir + "/" + name), out(dir + "/" + name));
  await writeFile(out("vehicle-credits.txt"), CREDITS);
  await copyFile(join(repo, "LICENSE"), out("software-license.txt"));
  // The standalone page normally redirects via port 8816. Inside the game
  // its play button returns directly to this same build, even in a CI run.
  const page = await Bun.file(join(repo, "scene/dhaka/landing/index.html")).text();
  await mkdir(out("landing"), { recursive: true });
  await writeFile(out("landing/index.html"), page.replace('href="/play/"', 'href="../../"'));
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

const MEDIA = /\.(mp3|m4a|ogg|wav|aac|flac|mp4|webm|mov|m4v|gif|png|jpe?g|webp|svg|avif|hdr|exr|ktx2|glb|gltf|woff2?|ttf|otf)$/i;
const BRAND = /6ix/i;

// list everything in the staged deck that is not code, data or allowed media.
// cityMedia holds files the city's own deck supplies, which it licenses itself.
export async function auditDhaka(root, cityMedia = new Set()) {
  const deck = join(root, "deck");
  const problems = [];
  for await (const path of walk(deck)) {
    const name = relative(deck, path);
    const base = name.split("/").at(-1);
    if (/^(radio|ambience)\//.test(name)) problems.push(name + ": toronto audio");
    else if (name.startsWith("mobile/")) {
      if (!CARS.includes(base)) problems.push(name + ": not an allowed phone model");
    } else if (name.startsWith("materials/")) {
      if (!isPolyHaven(base)) problems.push(name + ": not a poly haven texture");
    } else if (MEDIA.test(name)) {
      // world.webp is the regional imagery, bremner.glb the generated district.
      const generated = ["world.webp", "bremner.glb"].includes(name);
      if (!generated && !CARS.includes(name) && !cityMedia.has(name)) problems.push(name + ": unlisted media");
    }
    // Attribution to the software author is required, separate from game branding.
    if (/\.(js|txt|css|html)$/.test(name) && BRAND.test(await Bun.file(path).text()))
      problems.push(name + ": project branding");
  }
  return { problems };
}
