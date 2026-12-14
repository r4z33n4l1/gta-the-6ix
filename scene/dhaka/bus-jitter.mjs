// measures how smoothly the transit buses move in the built game: it serves
// deck/bus.js and deck/rides.js with a few lines that log every bus near the
// eye (path position, pose, speed) and the ride camera on each frame, plays a
// scene, and reports the worst per-frame jumps. two scenes: riding the dhaka
// chaka (?start=bus) and standing at the gulshan avenue spawn, then driving.
//
//   bun scene/dhaka/bus-jitter.mjs [url] [--out dir] [--seconds 45] [--only ride|street]
//   bun scene/dhaka/bus-jitter.mjs --logs dir --out dir   (score saved logs again)
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const out = resolve(flag("--out") || "target/ci/dhaka/bus-jitter");
const seconds = Number(flag("--seconds") || 45);
const only = flag("--only");
// --logs dir: score the logs a run saved there again, without a browser.
const logs = flag("--logs");
const url = args[0] || "http://127.0.0.1:8897/play/";
const KEY = "dhaka-drive";
await mkdir(out, { recursive: true });

// the probes: one per frame in the bus update and one in the ride camera.
const PROBES = {
  "deck/bus.js": [
    "const buses = flow.step(clock, { ...street, focus });",
    `const buses = flow.step(clock, { ...street, focus });
    (globalThis.__busLog ??= []).push({ w: performance.now(), clock, dt: street.dt ?? 0, eye: [eye.x, eye.z],
      b: buses.filter((b) => b.mine || Math.hypot(b.x - eye.x, b.z - eye.z) < 300).map((b) => {
        const p = pose(b.line, b);
        return [b.key, b.s, p.x, p.y, p.z, p.yaw, b.speed, b.mine ? 1 : 0, b.state.stop];
      }) });`,
  ],
  "deck/rides.js": [
    "    camera.updateProjectionMatrix();\n  }",
    "    camera.updateProjectionMatrix();\n    (globalThis.__camLog ??= []).push([performance.now(), now, mode, ...from, ...at]);\n  }",
  ],
};

const browser = logs ? null : await chromium.launch({
  headless: true,
  timeout: 120000,
  args: [
    process.platform === "darwin" ? "--use-angle=metal" : "--enable-unsafe-swiftshader",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
  ],
});

async function open(query, name) {
  const context = await browser.newContext({
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 1,
    recordVideo: { dir: join(out, name + "-video"), size: { width: 640, height: 360 } },
  });
  await context.addInitScript((key) => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour: 15 }));
      localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
    } catch {}
  }, KEY);
  let patched = 0;
  await context.route(/\/deck\/(bus|rides)\.js(\?|$)/, async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    for (const [file, [from, to]] of Object.entries(PROBES))
      if (route.request().url().includes(file) && body.includes(from)) {
        body = body.replace(from, to);
        patched++;
      }
    await route.fulfill({ response, body, headers: { ...response.headers(), "cache-control": "no-store" } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  page.on("pageerror", (error) => console.error(name, "page error:", error.message));
  await page.goto(url + query);
  await page.locator(".road-view > canvas").first().waitFor({ timeout: 90000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 120000 });
  await page.getByTestId("world").focus();
  const started = await page.evaluate(() => performance.now());
  return { context, page, patched: () => patched, started };
}

const wrapYaw = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// the per-frame jumps of every bus that is seen on consecutive frames.
function analyse(log, cams) {
  const last = new Map();
  const frames = [];
  const stats = { frames: log.length, busFrames: 0, keySplits: 0, mineFlips: 0 };
  for (let i = 0; i < log.length; i++) {
    const f = log[i];
    const dt = f.dt;
    const seen = new Set();
    for (const [raw, s, x, y, z, yaw, speed, mine, stop] of f.b) {
      // one bus by its rounded departure: the live build's keys wobbled in the last digits.
      const key = raw.replace(/\|([-\d.e]+)$/, (_, t) => "|" + Math.round(+t));
      seen.add(key);
      const p = last.get(key);
      last.set(key, { i, s, x, y, z, yaw, speed, mine, raw, moving: speed > 0.05, w: f.w });
      if (!p || p.i !== i - 1 || !(dt > 0)) continue;
      stats.busFrames++;
      if (p.raw !== raw) stats.keySplits++;
      if (p.mine !== mine) stats.mineFlips++;
      const step = Math.hypot(x - p.x, z - p.z);
      // a frame's step against what its reported speed allows.
      const v = step / dt;
      const a = (speed - p.speed) / dt;
      const yawRate = Math.abs(wrapYaw(yaw - p.yaw)) / dt;
      const dy = Math.abs(y - p.y);
      const score = Math.max(v / 12, Math.abs(a) / 4, yawRate / 1.2, dy / 0.5);
      frames.push({ i, w: f.w, clock: f.clock, key, mine, v, a, yawRate, dy, step, dt, score, speed });
    }
    for (const key of last.keys()) if (!seen.has(key)) last.delete(key);
  }
  const pick = (k) => frames.map((f) => Math.abs(f[k])).sort((a, b) => a - b);
  const pct = (arr, q) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * q))] : 0);
  const summary = {};
  for (const k of ["v", "a", "yawRate", "dy"]) {
    const arr = pick(k);
    summary[k] = { p50: +pct(arr, 0.5).toFixed(3), p99: +pct(arr, 0.99).toFixed(3), max: +(arr.at(-1) ?? 0).toFixed(3) };
  }
  // stopping dead or setting off at speed in a frame.
  summary.jolts = frames.filter((f) => Math.abs(f.a) * f.dt > 0.5).length;
  summary.keySplits = stats.keySplits;
  summary.mineFlips = stats.mineFlips;
  // faster than catch-up speed round the outside of a corner: a jump.
  summary.teleports = frames.filter((f) => f.v > 15).length;
  summary.hardAccel = frames.filter((f) => Math.abs(f.a) > 4).length;
  summary.yawSnaps = frames.filter((f) => f.yawRate > 1.2).length;
  summary.busFrames = frames.length;
  summary.frames = log.length;
  const rest = [...frames];
  summary.worst = rest
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((f) => ({ ...f, v: +f.v.toFixed(2), a: +f.a.toFixed(2), yawRate: +f.yawRate.toFixed(3), dy: +f.dy.toFixed(3), step: +f.step.toFixed(3), score: +f.score.toFixed(2) }));
  // the ride camera: per-frame eye movement and look-at swing.
  if (cams.length > 1) {
    const cam = [];
    for (let j = 1; j < cams.length; j++) {
      const [w0, n0, m0, ...a] = cams[j - 1];
      const [w1, n1, m1, ...b] = cams[j];
      const dt = n1 - n0;
      if (!(dt > 0) || m0 !== m1) continue;
      const eye = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / dt;
      const d0 = [a[3] - a[0], a[4] - a[1], a[5] - a[2]],
        d1 = [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
      const n = (v) => Math.hypot(...v);
      const cos = Math.min(1, (d0[0] * d1[0] + d0[1] * d1[1] + d0[2] * d1[2]) / (n(d0) * n(d1)));
      cam.push({ w: w1, clock: n1, mode: m1, eye, turn: Math.acos(cos) / dt });
    }
    const eye = cam.map((c) => c.eye).sort((a, b) => a - b),
      turn = cam.map((c) => c.turn).sort((a, b) => a - b);
    summary.camera = {
      frames: cam.length,
      eye: { p50: +pct(eye, 0.5).toFixed(3), p99: +pct(eye, 0.99).toFixed(3), max: +(eye.at(-1) ?? 0).toFixed(3) },
      turn: { p50: +pct(turn, 0.5).toFixed(3), p99: +pct(turn, 0.99).toFixed(3), max: +(turn.at(-1) ?? 0).toFixed(3) },
      worst: cam.sort((a, b) => b.turn - a.turn).slice(0, 5),
    };
  }
  return summary;
}

async function collect(page) {
  return page.evaluate(() => {
    const log = globalThis.__busLog ?? [],
      cams = globalThis.__camLog ?? [];
    globalThis.__busLog = [];
    globalThis.__camLog = [];
    return { log, cams };
  });
}

const report = { url, seconds, scenes: {} };

async function scene(name, query, act) {
  const { context, page, patched, started } = await open(query, name);
  if (patched() < 2) console.error(name, "probes patched:", patched(), "(expected 2)");
  await collect(page);
  const log = [],
    cams = [];
  const t0 = Date.now();
  await act(page, async () => {
    const got = await collect(page);
    log.push(...got.log);
    cams.push(...got.cams);
  });
  const got = await collect(page);
  log.push(...got.log);
  cams.push(...got.cams);
  const summary = analyse(log, cams);
  summary.videoStart = started;
  summary.wall = (Date.now() - t0) / 1000;
  report.scenes[name] = summary;
  await writeFile(join(out, name + "-log.json"), JSON.stringify({ log, cams, started }));
  const video = page.video();
  await context.close();
  summary.video = video ? await video.path() : null;
  console.log(name, JSON.stringify({ ...summary, worst: summary.worst.slice(0, 4) }, null, 1));
}

const wait = async (page, flush, ms) => {
  for (let t = 0; t < ms; t += 5000) {
    await page.waitForTimeout(Math.min(5000, ms - t));
    await flush();
  }
};

if (logs) {
  const { readFile } = await import("node:fs/promises");
  for (const name of ["ride", "street"]) {
    const { log, cams } = JSON.parse(await readFile(join(resolve(logs), name + "-log.json"), "utf8"));
    const summary = analyse(log, cams);
    report.scenes[name] = summary;
    console.log(name, JSON.stringify({ ...summary, worst: summary.worst.slice(0, 3) }));
  }
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 1));
  process.exit(0);
}

if (only !== "street")
  await scene("ride", "?start=bus", async (page, flush) => {
    await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.transit === "bus", null, { timeout: 30000 });
    await wait(page, flush, seconds * 1000);
  });
if (only !== "ride")
  await scene("street", "", async (page, flush) => {
    // stand at the spawn while the closed minute ends, then drive slowly up the avenue.
    await wait(page, flush, Math.max(20, seconds - 20) * 1000);
    await page.keyboard.down("w");
    await wait(page, flush, 6000);
    await page.keyboard.up("w");
    await wait(page, flush, 14000);
  });

await browser?.close();
await writeFile(join(out, "report.json"), JSON.stringify(report, null, 1));
console.log("report:", join(out, "report.json"));
