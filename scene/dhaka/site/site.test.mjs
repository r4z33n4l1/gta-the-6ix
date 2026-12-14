import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CONTROLS, HOSTED_CSP, MEDIA, hostedLanding } from "./landing.mjs";
import { auditSite, KNOWN_HOSTS, REPO, routed, stage } from "./stage.mjs";
import { createWorker } from "./serve.js";

const here = import.meta.dir;
const local = await Bun.file(join(REPO, "scene/dhaka/landing/index.html")).text();
const scratch = await mkdtemp(join(tmpdir(), "dhaka-site-"));
afterAll(() => rm(scratch, { recursive: true, force: true }));

const fetchedRefs = (html) =>
  [...html.matchAll(/\b(?:src|poster|srcset)\s*=\s*"([^"]*)"/g)].map((m) => m[1]);

describe("hosted landing page", () => {
  const page = hostedLanding(local);

  test("the local page marks each hosted region exactly once", () => {
    for (const name of ["status", "actions", "run", "credits"]) {
      expect(local.split(`<!-- hosted:${name} -->`)).toHaveLength(2);
      expect(local.split(`<!-- /hosted:${name} -->`)).toHaveLength(2);
    }
  });

  test("Play opens the hosted game, with no loopback address anywhere", () => {
    expect(page).toContain('<a class="btn btn-play" href="/play/">');
    expect(page).not.toMatch(/127\.0\.0\.1|localhost|8815|8816|serve\.mjs|play-city/);
    expect(page).not.toContain("hosted:");
  });

  test("credits the original game, OpenStreetMap and the fonts, and says it is unofficial", () => {
    expect(page).toContain("Rami Maalouf, released under the MIT License");
    expect(page).toContain("© OpenStreetMap contributors");
    expect(page).toContain("Open Database License (ODbL) 1.0");
    expect(page).toContain("SIL Open Font License");
    expect(page).toContain("Unofficial fan project. Not affiliated with");
  });

  test("summarises the controls", () => {
    for (const [key, action] of CONTROLS) expect(page).toContain(`<kbd>${key}</kbd><span>${action}</span>`);
  });

  test("loads only same-origin media, fonts and inline styles", () => {
    expect(page).toContain(`content="${HOSTED_CSP}"`);
    expect(page).not.toMatch(/<script|<iframe|@import|<link rel="(?:stylesheet|preconnect|preload)"/i);
    const refs = fetchedRefs(page);
    expect(refs).toEqual(expect.arrayContaining([MEDIA.loop, MEDIA.poster, MEDIA.trailer]));
    for (const ref of refs) expect(ref).toMatch(/^(?:\/[\w./-]+|data:)/);
    for (const [, url] of page.matchAll(/url\(\s*["']?([^"')]+)/g)) expect(url).toMatch(/^(?:\/deck\/dhaka-bangla-\d+\.woff2|#|data:)/);
  });

  test("hides the hero loop for reduced motion and keeps the original art", () => {
    expect(page).toContain("@media (prefers-reduced-motion: reduce) { .scene video { display: none; } .scene video ~ svg { display: block; } }");
    expect(page).not.toMatch(/6ix|playthe6ix|launch\/public|CN Tower|Toronto/i);
  });

  test("without a trailer there is no video", () => {
    const bare = hostedLanding(local, { trailer: false });
    expect(bare).not.toMatch(/<video|\/media\//);
    expect(bare).toContain('href="/play/"');
  });

  test("refuses a landing page that lost a region", () => {
    expect(() => hostedLanding(local.replace("<!-- hosted:run -->", ""))).toThrow(/hosted:run/);
  });
});

describe("worker config", () => {
  const text = Bun.file(join(here, "wrangler.jsonc")).text();
  test("is a public workers.dev site with no routes or storage; only the online relay and the telemetry dataset bind", async () => {
    const config = JSON.parse((await text).replace(/^\s*\/\/.*$/gm, ""));
    expect(config.name).toBe("gta-the-dhaka");
    expect(config.workers_dev).toBe(true);
    expect(config.observability).toEqual({ enabled: false });
    for (const key of ["routes", "route", "d1_databases", "kv_namespaces", "r2_buckets", "vars", "send_email"]) {
      expect(config[key]).toBeUndefined();
    }
    // online play: two relay Durable Objects (memory only) and edge rate limits, nothing else.
    expect(config.durable_objects.bindings.map((b) => b.name).sort()).toEqual(["DHAKA_DISTRICTS", "DHAKA_DRIVES"]);
    expect(config.migrations).toEqual([{ tag: "dhaka-online-v1", new_sqlite_classes: ["DhakaDriveRooms", "DhakaDriveDistrict"] }]);
    expect(config.ratelimits.map((r) => r.name).sort()).toEqual(["GUEST_ISSUES", "GUEST_JOINS", "GUEST_RENAMES", "MEDIA_REQUESTS", "TELEMETRY_EVENTS"]);
    expect(config.ratelimits.find((r) => r.name === "TELEMETRY_EVENTS").simple).toEqual({ limit: 4, period: 60 });
    expect(new Set(config.ratelimits.map((r) => r.namespace_id)).size).toBe(config.ratelimits.length);
    // anonymous session health: one Workers Analytics Engine dataset, nothing else.
    expect(config.analytics_engine_datasets).toEqual([{ binding: "TELEMETRY", dataset: "dhaka_telemetry" }]);
    expect(config.assets.directory).toBe("./.build/assets");
    expect(config.assets.run_worker_first).toEqual(["/media/*", "/api/*", "/drive"]);
  });

  test("routes only the chunked trailer and online play to the Worker", () => {
    for (const path of ["/media/trailer.mp4", "/api/guest", "/api/t", "/drive"]) expect(routed(path)).toBe(true);
    // the district model and the trailer's parts are free static assets.
    for (const path of ["/", "/play/", "/app.wasm", "/deck/bremner.glb", "/_parts/a.bin", "/deck/city.js"]) expect(routed(path)).toBe(false);
  });
});

describe("worker", () => {
  const bytes = new Uint8Array(10).map((_, i) => i);
  const parts = { "/_parts/a.bin": bytes.slice(0, 4), "/_parts/b.bin": bytes.slice(4, 8), "/_parts/c.bin": bytes.slice(8) };
  const assets = {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (parts[pathname]) return new Response(parts[pathname]);
      return new Response("asset " + pathname);
    },
  };
  const media = { "/media/trailer.mp4": { type: "video/mp4", size: 10, etag: '"x"', partSize: 4, parts: Object.keys(parts) } };
  const worker = createWorker(media);
  const get = (path, headers) => worker.fetch(new Request("https://gta-the-dhaka.example.workers.dev" + path, { headers }), { ASSETS: assets });

  test("serves chunked media whole and by range", async () => {
    const whole = await get("/media/trailer.mp4");
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(whole.headers.get("cache-control")).toContain("public");
    expect([...new Uint8Array(await whole.arrayBuffer())]).toEqual([...bytes]);
    const part = await get("/media/trailer.mp4", { Range: "bytes=3-8" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 3-8/10");
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([3, 4, 5, 6, 7, 8]);
  });

  test("limits chunked media per connection address", async () => {
    let calls = 0;
    const limiter = { limit: async ({ key }) => ({ success: key === "media:1.2.3.4" && ++calls <= 2 }) };
    const ask = (ip) => worker.fetch(new Request("https://gta-the-dhaka.example.workers.dev/media/trailer.mp4", { headers: { "CF-Connecting-IP": ip } }), { ASSETS: assets, MEDIA_REQUESTS: limiter });
    expect((await ask("1.2.3.4")).status).toBe(200);
    expect((await ask("1.2.3.4")).status).toBe(200);
    const third = await ask("1.2.3.4");
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBe("60");
    expect((await ask("5.6.7.8")).status).toBe(429);
  });

  test("hides the parts and passes everything else to the assets", async () => {
    expect((await get("/_parts/a.bin")).status).toBe(404);
    expect((await get("/media/%2e%2e%2fexact.json")).status).toBe(404);
    expect(await (await get("/media/other.mp4")).text()).toBe("asset /media/other.mp4");
  });
});

async function fakeGame(root, extra = {}) {
  const files = {
    "exact.json": JSON.stringify({ app: { id: "com.exact.dhaka-drive" } }),
    "index.html": '<!doctype html><base href="/"><script type="module" src="./glue.js"></script>',
    "glue.js": "export const x = 1;",
    "app.wasm": "wasm",
    "bake.json": "{}",
    ".exact-build.json": "{}",
    "deck/city.js": 'fetch("https://api.open-meteo.com/v1/forecast")',
    "deck/landing/index.html": '<a href="../../">Play</a>',
    "deck/dhaka-bangla-600.woff2": "font",
    "deck/map-sources.txt": "© OpenStreetMap contributors https://download.geofabrik.de/",
    ...extra,
  };
  for (const [name, body] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), body);
  }
  // a draco district is about 15 MB; over the old 20 MB part size, it still ships whole.
  await writeFile(join(root, "deck/bremner.glb"), new Uint8Array(21 * 1024 * 1024).fill(7));
}

async function fakeMedia(dir) {
  await mkdir(dir, { recursive: true });
  for (const name of ["trailer.mp4", "hero-loop.mp4", "poster.jpg"]) await writeFile(join(dir, name), "media " + name);
}

describe("stage", () => {
  test("assembles the landing, the game under /play/ and chunked media", async () => {
    const game = join(scratch, "game");
    const media = join(scratch, "media");
    const build = join(scratch, "build");
    await fakeGame(game);
    await fakeMedia(media);
    const { assets, media: chunked, before } = await stage({ game, media, build, log: () => {} });
    const read = (name) => Bun.file(join(assets, name));
    expect(await read("play/index.html").text()).toContain('<base href="/">');
    expect(await read("index.html").text()).toContain('href="/play/"');
    expect(await read("deck/landing/index.html").text()).toBe(await read("index.html").text());
    expect(await read("_headers").text()).toContain("X-Content-Type-Options: nosniff");
    for (const name of ["bake.json", ".exact-build.json", "media/trailer.mp4"]) expect(await read(name).exists()).toBe(false);
    expect(Object.keys(chunked).sort()).toEqual(["/media/hero-loop.mp4", "/media/trailer.mp4"]);
    expect(read("deck/bremner.glb").size).toBe(21 * 1024 * 1024);
    // one part for each short fake video.
    expect((await readdir(join(assets, "_parts"))).length).toBe(2);
    expect(await read("media/poster.jpg").exists()).toBe(true);
    expect(await Bun.file(join(build, "media.json")).json()).toEqual(chunked);
    expect(before.groups["trailer media"].files).toBe(3);
  });

  test("refuses a game file over 25 MiB, such as an uncompressed district", async () => {
    const game = join(scratch, "plain");
    await fakeGame(game);
    await writeFile(join(game, "deck/bremner.glb"), new Uint8Array(26 * 1024 * 1024));
    await expect(stage({ game, trailer: false, build: join(scratch, "b5"), log: () => {} })).rejects.toThrow(
      /deck\/bremner.glb: \d+ bytes is over the 25 MiB asset limit/,
    );
  });

  test("refuses a build that is not Dhaka, or a missing trailer", async () => {
    const other = join(scratch, "other");
    await fakeGame(other, { "exact.json": JSON.stringify({ app: { id: "com.exact.toronto-drive" } }) });
    await expect(stage({ game: other, build: join(scratch, "b2"), log: () => {} })).rejects.toThrow(/not a Dhaka web build/);
    const game = join(scratch, "game2");
    await fakeGame(game);
    await expect(stage({ game, media: join(scratch, "none"), build: join(scratch, "b3"), log: () => {} })).rejects.toThrow(/trailer\.mjs/);
    const { assets, media } = await stage({ game, trailer: false, build: join(scratch, "b4"), log: () => {} });
    expect(await auditSite(assets, { trailer: false, chunked: media })).toEqual([]);
  });

  test("the audit names upstream branding, media, loopback pages and unknown hosts", async () => {
    const game = join(scratch, "bad");
    await fakeGame(game, {
      "deck/radio/track.mp3": "x",
      "deck/hud.js": "const brand = 'the " + "6" + "ix';",
      "intro.mp4": "x",
      "deck/tracker.js": 'fetch("https://tracker.example.com/beacon")',
    });
    await fakeMedia(join(game, "media"));
    const problems = await auditSite(game);
    const text = problems.join("\n");
    expect(text).toContain("radio/track.mp3: toronto audio");
    expect(text).toContain("deck/hud.js: project branding");
    expect(text).toContain("intro.mp4: media outside deck/ and media/");
    expect(text).toContain("unreviewed external host tracker.example.com");
    expect(text).toContain("index.html: missing");
    expect(KNOWN_HOSTS.has("tracker.example.com")).toBe(false);
  });

  test("the audit rejects a hosted page with loopback links or no credits", async () => {
    const root = join(scratch, "pages");
    await fakeGame(root);
    await mkdir(join(root, "play"), { recursive: true });
    await writeFile(join(root, "play/index.html"), '<base href="/">');
    const page = hostedLanding(local, { trailer: false });
    await writeFile(join(root, "index.html"), page.replace('href="/play/"', 'href="http://127.0.0.1:8815/"'));
    await writeFile(join(root, "deck/landing/index.html"), page.replaceAll("© OpenStreetMap contributors", "OSM"));
    const problems = (await auditSite(root, { trailer: false })).join("\n");
    expect(problems).toContain("index.html: loopback address in a hosted page");
    expect(problems).toContain("index.html: Play does not open /play/");
    expect(problems).toContain("deck/landing/index.html: missing the OpenStreetMap credit");
  });
});

const built = process.env.DHAKA_WEB_DIST;
test.skipIf(!built)("the real Dhaka build stages and passes the audit", async () => {
  const { after, media } = await stage({ game: built, trailer: false, build: join(scratch, "real"), log: () => {} });
  expect(Object.keys(media)).toEqual([]);
  expect(after.files).toBeLessThan(20000);
}, 120000);

describe("preview assets", async () => {
  const { directoryAssets } = await import("./preview.mjs");
  const root = join(scratch, "preview");
  await mkdir(join(root, "play"), { recursive: true });
  await writeFile(join(root, "index.html"), "landing");
  await writeFile(join(root, "play/index.html"), "game");
  await writeFile(join(root, "_headers"), "/*");
  await writeFile(join(root, "app.wasm"), "0123456789");
  const assets = directoryAssets(root);
  const get = (path, headers) => assets.fetch(new Request("http://127.0.0.1:8817" + path, { headers }));

  test("serves folders, types and ranges like the binding", async () => {
    expect(await (await get("/")).text()).toBe("landing");
    expect(await (await get("/play/")).text()).toBe("game");
    expect((await get("/play")).status).toBe(307);
    expect((await get("/app.wasm")).headers.get("content-type")).toBe("application/wasm");
    const part = await get("/app.wasm", { Range: "bytes=2-4" });
    expect(part.status).toBe(206);
    expect(await part.text()).toBe("234");
  });

  test("hides _headers and paths outside the site", async () => {
    for (const path of ["/_headers", "/../site.test.mjs", "/missing.js"]) expect((await get(path)).status).toBe(404);
  });
});
