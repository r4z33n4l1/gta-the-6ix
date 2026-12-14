// Assemble the public GTA: The Dhaka site for `wrangler deploy`:
//   /            the hosted landing page (scene/dhaka/landing + landing.mjs)
//   /play/       the Dhaka web build (`./play-city dhaka --build-only`)
//   /media/      the trailer, hero loop and poster (trailer.mjs)
// then audit the result and print the inventory. It never builds the game.
//
//   bun scene/dhaka/site/stage.mjs [--game <web-dist>] [--media <dir>] [--no-trailer]
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { constants, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { packMedia } from "../../../hosting/pack-media.mjs";
import { auditDhaka, DHAKA } from "../../editions/dhaka.mjs";
import { hostedLanding, MEDIA } from "./landing.mjs";

const here = import.meta.dir;
export const REPO = resolve(here, "../../..");
export const DEFAULT_GAME = join(REPO, "target/cache/build/dhaka-drive/target/web-dist");
export const DEFAULT_MEDIA = join(REPO, "target/dhaka-trailer");
export const BUILD = join(here, ".build");

// Cloudflare Workers static assets: 25 MiB per file, 20,000 files per version on the free plan.
export const MAX_FILE = 25 * 1024 * 1024;
export const MAX_FILES = 20000;
// build metadata the page never loads (upstream's stage skips the same files).
const SKIP = new Set(["app.plan.map.json", "bake.json"]);
const FONTS = new Set(["dhaka-bangla-600.woff2", "dhaka-bangla-700.woff2"]);
const MEDIA_FILES = Object.values(MEDIA).map((path) => path.slice(1));
const HOSTED_PAGES = ["index.html", "deck/landing/index.html"];
const TEXT = /\.(html|js|mjs|css|json|txt|webmanifest|svg)$/i;
// Hosts that appear in the shipped code. Only api.open-meteo.com is ever fetched, and
// only when a player picks live weather; the rest are credit links or XML namespaces.
export const KNOWN_HOSTS = new Set([
  "www.w3.org", "www.openstreetmap.org", "opendatacommons.org", "open-meteo.com", "api.open-meteo.com",
  "www.adsb.lol", "jcgt.org", "gml.noaa.gov", "developer.mozilla.org", "render.invalid",
  "mint.gg", "creativecommons.org", "polyhaven.com", "openfontlicense.org", "scripts.sil.org",
  "github.com", "fonts.google.com", "opensource.org", "www.apache.org", "threejs.org",
  // data credits: google open buildings (footprints, heights) and overture maps places.
  "sites.research.google", "docs.overturemaps.org", "overturemaps.org",
]);
const LOOPBACK = /\b(?:127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)\b/;

function routePatterns() {
  const text = readFileSync(join(here, "wrangler.jsonc"), "utf8");
  const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));
  return config.assets.run_worker_first;
}
// wrangler's run_worker_first patterns: a literal path or a trailing /* prefix.
export const routed = (path, patterns = routePatterns()) =>
  patterns.some((p) => (p.endsWith("/*") ? path.startsWith(p.slice(0, -1)) : path === p));

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** Check a staged site; returns a list of problems (empty when it may ship). */
export async function auditSite(root, { trailer = true, chunked = {} } = {}) {
  const problems = [...(await auditDhaka(root, FONTS)).problems];
  const has = async (name) =>
    Object.hasOwn(chunked, "/" + name) || (await stat(join(root, name)).catch(() => null))?.isFile();
  for (const name of ["index.html", "play/index.html", "app.wasm", "exact.json", "deck/bremner.glb", ...HOSTED_PAGES,
    ...(trailer ? MEDIA_FILES : [])]) {
    if (!(await has(name))) problems.push(name + ": missing");
  }
  if (await has("exact.json")) {
    const id = (await Bun.file(join(root, "exact.json")).json()).app?.id;
    if (id !== DHAKA.id) problems.push("exact.json: app id " + id + " is not " + DHAKA.id);
  }
  const hosts = new Set();
  let count = 0;
  for await (const path of walk(root)) {
    const name = relative(root, path);
    count++;
    const size = (await stat(path)).size;
    // files over the limit are fine here only when the Worker serves them in parts (the trailer, see stage()).
    if (size > MAX_FILE && !routed("/" + name)) problems.push(name + ": " + size + " bytes is over the 25 MiB asset limit");
    if (/6ix/i.test(name)) problems.push(name + ": project branding in a file name");
    const top = name.split("/")[0];
    if (top === "media" && !MEDIA_FILES.includes(name)) problems.push(name + ": unlisted media");
    if (!["deck", "media", "_parts"].includes(top) && /\.(mp3|m4a|ogg|wav|mp4|webm|mov|png|jpe?g|webp|gif|glb|woff2?|ttf|otf)$/i.test(name))
      problems.push(name + ": media outside deck/ and media/");
    if (!TEXT.test(name) || top === "_parts") continue;
    const text = await Bun.file(path).text();
    if (/6ix|playthe6ix/i.test(text)) problems.push(name + ": project branding");
    // licence and credit texts may name any site; only code can fetch one.
    if (!name.endsWith(".txt")) for (const [, host] of text.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(host.toLowerCase());
  }
  if (count > MAX_FILES) problems.push(count + " files is over the " + MAX_FILES + " file limit");
  for (const host of hosts) if (!KNOWN_HOSTS.has(host)) problems.push("unreviewed external host " + host);
  for (const name of HOSTED_PAGES) {
    if (!(await has(name))) continue;
    const html = await Bun.file(join(root, name)).text();
    if (LOOPBACK.test(html)) problems.push(name + ": loopback address in a hosted page");
    if (!html.includes("© OpenStreetMap contributors")) problems.push(name + ": missing the OpenStreetMap credit");
    if (!/Unofficial fan project\. Not affiliated/.test(html)) problems.push(name + ": missing the unofficial notice");
    if (!html.includes('href="/play/"')) problems.push(name + ": Play does not open /play/");
    if (/<script|<iframe|@import/i.test(html)) problems.push(name + ": scripts or imports in a hosted page");
    // anything the browser fetches must be same-origin; plain links may leave the site.
    for (const [, attr, url] of html.matchAll(/\b(src|poster|srcset|href)\s*=\s*"([^"]*)"/g)) {
      const fetched = attr !== "href" || /<link[^>]*$/.test(html.slice(0, html.indexOf(url)));
      if (fetched && /^(?:https?:)?\/\//i.test(url)) problems.push(name + ": loads " + url);
    }
    for (const [, url] of html.matchAll(/url\(\s*["']?([^"')]+)/g)) {
      if (!/^(?:\/|#|data:)/.test(url)) problems.push(name + ": css loads " + url);
    }
  }
  const play = (await has("play/index.html")) ? await Bun.file(join(root, "play/index.html")).text() : "";
  if (play && !play.includes('<base href="/">')) problems.push("play/index.html: expected <base href=\"/\"> so assets load from the root");
  if (/<script[^>]+src="(?:https?:)?\/\//i.test(play)) problems.push("play/index.html: loads a remote script");
  return problems;
}

/** Size and file count by group, for the deploy log. */
export async function inventory(root) {
  const groups = new Map();
  let total = 0;
  let files = 0;
  const groupOf = (name) => {
    if (name.startsWith("_parts/")) return "chunked media parts";
    if (name.startsWith("media/")) return "trailer media";
    if (HOSTED_PAGES.includes(name) || name === "_headers") return "landing";
    if (name.startsWith("play/")) return "game page";
    if (/^deck\/.*\.(glb|bin|gz|webp)$/.test(name) || name === "deck/district.json") return "models and map data";
    if (name.startsWith("deck/materials/")) return "textures (CC0)";
    if (/\.woff2$/.test(name)) return "fonts (OFL)";
    if (name.endsWith(".wasm")) return "wasm";
    return name.startsWith("deck/") ? "deck code and data" : "engine code and data";
  };
  for await (const path of walk(root)) {
    const name = relative(root, path);
    const size = (await stat(path)).size;
    const group = groupOf(name);
    const entry = groups.get(group) ?? { files: 0, bytes: 0, largest: ["", 0] };
    entry.files++;
    entry.bytes += size;
    if (size > entry.largest[1]) entry.largest = [name, size];
    groups.set(group, entry);
    total += size;
    files++;
  }
  return { files, bytes: total, groups: Object.fromEntries([...groups].sort((a, b) => b[1].bytes - a[1].bytes)) };
}

const mb = (bytes) => (bytes / 1048576).toFixed(1) + " MB";
export function formatInventory({ files, bytes, groups }) {
  const rows = Object.entries(groups).map(([group, g]) =>
    `  ${group.padEnd(24)} ${String(g.files).padStart(5)} files  ${mb(g.bytes).padStart(9)}   largest ${g.largest[0]} (${mb(g.largest[1])})`);
  return [...rows, `  ${"total".padEnd(24)} ${String(files).padStart(5)} files  ${mb(bytes).padStart(9)}`].join("\n");
}

const HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
/
  X-Frame-Options: DENY
/index.html
  X-Frame-Options: DENY
/deck/landing/*
  X-Frame-Options: DENY
`;

/** Copy the build, landing and trailer into `out` (default .build/assets) and audit it. */
export async function stage({ game = DEFAULT_GAME, media = DEFAULT_MEDIA, trailer = true, build = BUILD, log = console.log } = {}) {
  const manifest = await Bun.file(join(game, "exact.json")).json().catch(() => null);
  if (manifest?.app?.id !== DHAKA.id) {
    throw Error(`${game} is not a Dhaka web build (run ./play-city dhaka --build-only first)`);
  }
  const staging = join(build, "staging");
  const assets = join(build, "assets");
  await rm(staging, { recursive: true, force: true });
  const files = new Set();
  async function put(source, name) {
    if (files.has(name)) throw Error("duplicate site file " + name);
    files.add(name);
    const target = join(staging, name);
    await mkdir(dirname(target), { recursive: true });
    // copy-on-write clones keep a 170 MB stage cheap on a full APFS disk, and unlike hard
    // links they stay unchanged if a rebuild rewrites the source in place.
    await copyFile(source, target, constants.COPYFILE_FICLONE);
  }
  async function tree(source, prefix = "") {
    for (const entry of await readdir(source, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || SKIP.has(entry.name)) continue;
      const from = join(source, entry.name);
      const name = prefix + entry.name;
      if (entry.isDirectory()) await tree(from, name + "/");
      else if (entry.isFile()) await put(from, name === "index.html" ? "play/index.html" : name);
      else throw Error("unexpected link or special file " + name);
    }
  }
  await tree(game);
  const page = hostedLanding(await Bun.file(join(REPO, "scene/dhaka/landing/index.html")).text(), { trailer });
  for (const name of [...HOSTED_PAGES, "_headers"]) {
    const target = join(staging, name);
    await rm(target, { force: true });
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, name === "_headers" ? HEADERS : page);
    files.add(name);
  }
  if (trailer) {
    for (const name of MEDIA_FILES) {
      const source = join(media, name.slice("media/".length));
      if (!(await Bun.file(source).exists())) {
        throw Error(`missing ${source}: run bun scene/dhaka/site/trailer.mjs, or stage with --no-trailer`);
      }
      await put(source, name);
    }
  }
  const problems = await auditSite(staging, { trailer });
  if (problems.length) throw Error("the staged Dhaka site must not ship:\n  " + problems.join("\n  "));

  const before = await inventory(staging);
  // only the trailer videos are split, for byte ranges behind the Worker. every
  // game file, the draco district included, is a plain static asset under 25 MiB:
  // the audit above refuses a larger one, such as an uncompressed district model.
  const chunked = await packMedia(staging, { include: (url) => url.startsWith("/media/") });
  for (const path of Object.keys(chunked)) {
    if (!routed(path)) throw Error(path + " was chunked but wrangler.jsonc run_worker_first does not route it to the Worker");
  }
  for await (const path of walk(staging)) {
    if ((await stat(path)).size > MAX_FILE) throw Error(relative(staging, path) + " is still over 25 MiB after chunking");
  }
  await rm(assets, { recursive: true, force: true });
  await rename(staging, assets);
  await writeFile(join(build, "media.json"), JSON.stringify(chunked, null, 1));
  const after = await inventory(assets);
  log(`Staged GTA: The Dhaka from ${game}${trailer ? " with the trailer" : " without a trailer"}`);
  log("Site before chunking (what players download):\n" + formatInventory(before));
  log(`Uploaded: ${after.files} files, ${mb(after.bytes)}; chunked through the Worker: ${Object.keys(chunked).join(", ") || "none"}`);
  log("Audit passed: no upstream media or branding, credits present, no loopback or remote loads in the hosted pages.");
  return { assets, media: chunked, before, after };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : args[i + 1];
  };
  try {
    await stage({
      game: resolve(flag("--game") ?? process.env.DHAKA_WEB_DIST ?? DEFAULT_GAME),
      media: resolve(flag("--media") ?? DEFAULT_MEDIA),
      trailer: !args.includes("--no-trailer"),
    });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

