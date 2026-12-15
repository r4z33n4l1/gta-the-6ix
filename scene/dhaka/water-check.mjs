// headless check of dhaka's water in the built game: drive a car off the
// street into the gulshan lake, watch it splash, float and settle, get out,
// swim (and dive), climb out onto the gulshan lake jetty, then swim up to one
// of the daytime swimmers. it saves a screenshot of each and fails if a step
// does not happen. run while the build is served on 8815:
//
//   bun scene/dhaka/water-check.mjs [url] [--out dir]
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PROBE } from "./deck/water-areas.js";
import { jetties } from "./deck/water-routes.js";
import { blankReasons, decodePng, measure } from "./pixels.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const out = resolve(flag("--out") || "target/ci/dhaka/water");
const url = args[0] || "http://127.0.0.1:8815/";
const KEY = "dhaka-drive";
await mkdir(out, { recursive: true });
const report = { url, started: new Date().toISOString(), shots: {}, steps: {}, failures: [] };
const fail = (message) => {
  console.error("FAIL", message);
  report.failures.push(message);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const browser = await chromium.launch({
  headless: true,
  timeout: 120000,
  args: [
    process.platform === "darwin" ? "--use-angle=metal" : "--enable-unsafe-swiftshader",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
  ],
});

async function shot(page, name) {
  const path = join(out, name + ".png");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path });
  report.shots[name] = path;
  const stats = measure(decodePng(await readFile(path)));
  const blank = blankReasons(stats);
  if (blank.length) fail(`${name} looks blank: ${blank.join(", ")}`);
  console.log("screenshot", path);
}
const pose = (page) => page.getByTestId("city-pose").evaluate((el) => el.textContent.split(",").map(Number));
// swim, dive, surface, depth, kind, sunk, car surface, splashes (logic/src/physics.rs water_pose).
const water = (page) =>
  page.getByTestId("water").evaluate((el) => (el.textContent ? el.textContent.split(",").map(Number) : null));
async function until(page, test, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    const w = await water(page);
    const p = await pose(page);
    if (test(w, p)) return { w, p };
    if (Date.now() > end) throw Error(`timed out: ${what} (water ${w}, pose ${p.slice(0, 8)})`);
    await page.waitForTimeout(100);
  }
}

async function open() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript((key) => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour: 11 }));
      localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
    } catch {}
  }, KEY);
  const origin = new URL(url);
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (["data:", "blob:"].includes(target.protocol) || target.origin === origin.origin) return route.continue();
    fail("external request blocked: " + route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  page.on("pageerror", (error) => fail("page error: " + (error.stack || error.message)));
  page.on("console", (message) => {
    if (message.type() === "error") fail("console error: " + message.text());
  });
  await page.goto(url);
  await page.locator(".road-view > canvas").first().waitFor({ timeout: 90000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 120000 });
  await page.waitForFunction(() => document.querySelector("[data-testid=city-pose]")?.textContent?.includes(","));
  await page.locator(".dhaka-wallet").waitFor({ timeout: 30000 });
  await page.getByTestId("world").focus();
  return page;
}

async function teleport(page, [x, z], heading) {
  await page.evaluate(
    ([x, z, h]) => {
      const field = document.querySelector('[data-testid="race-grid"]');
      field.value = [x.toFixed(2), z.toFixed(2), h.toFixed(5)].join(",");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    },
    [x, z, heading],
  );
  await page.waitForFunction(
    ([x, z]) => {
      const p = document.querySelector("[data-testid=city-pose]").textContent.split(",").map(Number);
      return Math.hypot(p[0] - x, p[1] - z) < 1.5;
    },
    [x, z],
    { timeout: 10000 },
  );
  await page.getByTestId("world").focus();
}

// swim (w held) toward a point, turning with a and d; stop when done() says so.
async function swimTo(page, [tx, tz], done, ms) {
  await page.keyboard.down("w");
  let turning = null;
  const end = Date.now() + ms;
  try {
    for (;;) {
      const w = await water(page);
      const p = await pose(page);
      if (done(w, p)) return { w, p };
      if (Date.now() > end) throw Error(`could not reach ${tx},${tz} (water ${w}, pose ${p.slice(0, 3)})`);
      const err = wrap(Math.atan2(tx - p[0], -(tz - p[1])) - p[2]);
      const key = Math.abs(err) < 0.12 ? null : err > 0 ? "d" : "a";
      if (key !== turning) {
        if (turning) await page.keyboard.up(turning);
        if (key) await page.keyboard.down(key);
        turning = key;
      }
      await page.waitForTimeout(80);
    }
  } finally {
    if (turning) await page.keyboard.up(turning);
    await page.keyboard.up("w");
  }
}

async function car(page) {
  const [x, z, heading] = PROBE;
  await teleport(page, [x, z], heading);
  await page.waitForTimeout(1500);
  const before = await water(page);
  if (before) fail("the street at the probe should be dry, got water " + before);
  await page.keyboard.down("w");
  let entry;
  try {
    entry = await until(page, (w) => w?.[5] > 0, 12000, "the car reaching the lake");
  } finally {
    await page.keyboard.up("w");
  }
  report.steps.entry = { water: entry.w, speed: entry.p[7] };
  await page.waitForTimeout(250);
  await shot(page, "car-splash");
  await page.waitForTimeout(2200);
  const floating = await pose(page);
  report.steps.floating = { speed: floating[7], rpm: floating[11], water: await water(page) };
  if (Math.abs(floating[7]) > 1) fail(`the car should slow sharply in the water (${floating[7]} m/s)`);
  if (floating[11] !== 0) fail("the engine should stall in the water");
  // full throttle does nothing now.
  await page.keyboard.down("w");
  await page.waitForTimeout(1500);
  await page.keyboard.up("w");
  const stalled = await pose(page);
  if (Math.abs(stalled[7]) > 0.3) fail(`the stalled car must not drive in the water (${stalled[7]} m/s)`);
  await until(page, (w) => w?.[5] >= 8.9, 12000, "the car settling");
  report.steps.settled = await water(page);
  await shot(page, "car-settled");
}

async function swim(page) {
  await page.keyboard.press("e");
  await until(page, (_, p) => p[6] === 1, 8000, "getting out of the car");
  let state = await water(page);
  if (state?.[0] !== 1) {
    await page.keyboard.down("w");
    try {
      state = (await until(page, (w) => w?.[0] === 1, 6000, "starting to swim")).w;
    } finally {
      await page.keyboard.up("w");
    }
  }
  report.steps.swimming = state;
  // a few strokes away from the car, then look.
  await page.keyboard.down("w");
  await page.waitForTimeout(2500);
  await shot(page, "swimming-player");
  await page.keyboard.up("w");
  // dive a little while holding space.
  await page.keyboard.down("Space");
  try {
    report.steps.dive = (await until(page, (w) => w?.[1] > 0.35, 6000, "diving")).w;
    await shot(page, "diving");
  } finally {
    await page.keyboard.up("Space");
  }
  await until(page, (w) => w?.[1] === 0, 6000, "surfacing");
  // to the gulshan lake jetty and up onto its pontoon.
  const jetty = jetties.find((j) => j.id === "gulshan-lake");
  const out = await swimTo(page, jetty.berth, (w) => !w || w[0] === 0, 90000);
  report.steps.climbedOut = { water: out.w, pose: out.p.slice(0, 3), berth: jetty.berth };
  const distance = Math.hypot(out.p[0] - jetty.berth[0], out.p[1] - jetty.berth[1]);
  if (distance > 8) fail(`climbed out ${distance.toFixed(1)} m from the jetty`);
  await page.waitForTimeout(600);
  await shot(page, "climbed-out-jetty");
}

async function swimmers(page) {
  const list = await page.evaluate(() => document.querySelector(".road-view").waterSwimmers?.() ?? []);
  report.steps.swimmers = list;
  if (!list.length) throw Error("no daytime swimmers near the gulshan lake");
  // they swim at the surface of the lake (-0.12 or the core's -0.85).
  for (const s of list) if (s.y > 0 || s.y < -0.9) fail(`a swimmer is not at the surface (${s.y})`);
  const me = await pose(page);
  const nearest = list.sort((a, b) => Math.hypot(a.x - me[0], a.z - me[1]) - Math.hypot(b.x - me[0], b.z - me[1]))[0];
  // back into the water and up to them; they keep a few metres away.
  await swimTo(
    page,
    [nearest.x, nearest.z],
    (_, p) => Math.hypot(p[0] - nearest.x, p[1] - nearest.z) < 11,
    90000,
  );
  await page.waitForTimeout(400);
  await shot(page, "npc-swimmer");
  report.steps.swimmersAfter = await page.evaluate(() => document.querySelector(".road-view").waterSwimmers?.() ?? []);
}

async function restart(page) {
  await page.getByTestId("restart").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=city-pose]").textContent.split(",")[6] === "0", null, { timeout: 15000 });
  await page.waitForTimeout(800);
  const w = await water(page);
  report.steps.restart = { water: w, pose: (await pose(page)).slice(0, 7) };
  if (w) fail("a restart must leave the car dry, got water " + w);
}

let error, page;
try {
  page = await open();
  await car(page);
  await swim(page);
  await swimmers(page);
  await restart(page);
} catch (e) {
  error = e;
  fail(e.stack || e.message);
  if (page) await page.screenshot({ path: join(out, "failure.png") }).catch(() => {});
} finally {
  await browser.close();
  report.finished = new Date().toISOString();
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
}
if (error || report.failures.length) {
  console.error(report.failures.length + " failure(s)");
  process.exit(1);
}
console.log("Dhaka water checks passed: car into the lake, swim, dive, jetty and swimmers.");
