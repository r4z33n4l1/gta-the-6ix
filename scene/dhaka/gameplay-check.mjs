// headless check of dhaka gameplay in the built game: a ride-hail pickup, the
// drop-off rating, a flooded street that slows the car, and a new street race.
// it saves a screenshot of each and fails if a step does not happen. run while
// the build is served on 8815 (scene/dhaka/ci.mjs does this after check.mjs).
//
//   bun scene/dhaka/gameplay-check.mjs [url] [--out dir]
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { floods } from "./deck/dhaka-hazards.js";
import { carStands } from "./deck/fare-places.js";
import { pilots } from "./deck/autopilot.js";
import { blankReasons, decodePng, measure } from "./pixels.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const out = resolve(flag("--out") || "target/ci/dhaka/gameplay");
const url = args[0] || "http://127.0.0.1:8815/";
const KEY = "dhaka-drive";
await mkdir(out, { recursive: true });
const report = { url, started: new Date().toISOString(), shots: {}, failures: [] };
const fail = (message) => {
  console.error("FAIL", message);
  report.failures.push(message);
};

// road directions from the survey, so a teleport faces along the street.
const survey = await Bun.file(new URL("./dhaka.json", import.meta.url).pathname).json();
const roads = survey.roads.map((r) => ({ ...r, points: r.points.map(([x, y]) => [x, -y]) }));
function along(at) {
  let best = null,
    bestD = Infinity;
  for (const r of roads)
    for (let i = 1; i < r.points.length; i++) {
      const [a, b] = [r.points[i - 1], r.points[i]];
      const dx = b[0] - a[0],
        dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / (len * len)));
      const d = Math.hypot(a[0] + dx * t - at[0], a[1] + dz * t - at[1]);
      if (d < bestD) {
        bestD = d;
        best = [dx / len, dz / len];
      }
    }
  return best;
}
// the simulation's heading: forward is (sin h, -cos h).
const headingOf = ([dx, dz]) => Math.atan2(dx, -dz);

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
  console.log("screenshot", path);
}
const pose = (page) => page.getByTestId("city-pose").evaluate((el) => el.textContent.split(",").map(Number));
const appState = (page) => page.locator(".dhaka-app").getAttribute("data-state");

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

// try a few spots back along the road until the simulation accepts one.
async function approach(page, target, back) {
  const dir = along(target);
  for (const k of [1, 0.7, 1.4, 0.4, 0]) {
    const at = [target[0] - dir[0] * back * k, target[1] - dir[1] * back * k];
    try {
      await teleport(page, at, headingOf(dir));
      return { at, dir };
    } catch {
      /* obstructed: the simulation kept its old pose */
    }
  }
  throw Error("no clear grid near " + target);
}

async function holdFor(page, key, ms) {
  await page.keyboard.down(key);
  let top = 0;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    top = Math.max(top, Math.abs((await pose(page))[7]) * 3.6);
    await page.waitForTimeout(50);
  }
  await page.keyboard.up(key);
  return Math.round(top);
}

async function open() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript((key) => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour: 15 }));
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

async function fares(page) {
  // go online: an offer appears, then accept it.
  await page.keyboard.press("u");
  await page.locator('.dhaka-app[data-state="offer"]').waitFor({ timeout: 20000 });
  report.offer = await page.locator(".dhaka-app").innerText();
  await page.keyboard.press("u");
  // the states the app passes through just after accepting.
  report.afterAccept = await page.evaluate(async () => {
    const seen = [];
    for (let i = 0; i < 30; i++) {
      const app = document.querySelectorAll(".dhaka-app");
      seen.push([app.length, ...[...app].map((a) => a.dataset.state + ":" + (a.dataset.why || "")), document.querySelector(".road-view")?.dataset.gameplayMounts].join(" "));
      await new Promise((r) => setTimeout(r, 100));
    }
    return [...new Set(seen)];
  });
  console.log("after accept", report.afterAccept);
  await page.locator('.dhaka-app[data-state="pickup"]').waitFor({ timeout: 5000 });
  const pickup = (await page.locator(".dhaka-app").getAttribute("data-pickup")).split(",").map(Number);
  const drop = (await page.locator(".dhaka-app").getAttribute("data-drop")).split(",").map(Number);
  report.pickup = pickup;
  report.drop = drop;
  // pull up short of the stand: the teal marker and the waiting rider ahead.
  await approach(page, pickup, 26);
  await page.waitForTimeout(1800);
  await shot(page, "fare-pickup");
  // stop at the stand; the rider boards after a short wait.
  await approach(page, pickup, 3);
  await page.locator('.dhaka-app[data-state="ride"]').waitFor({ timeout: 15000 });
  const before = await page.locator(".dhaka-wallet .amount").textContent();
  await approach(page, drop, 3);
  await page.locator('.dhaka-app[data-state="receipt"]').waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  report.receipt = await page.locator(".dhaka-app").innerText();
  report.wallet = [before, await page.locator(".dhaka-wallet .amount").textContent()];
  console.log("receipt", report.receipt.replace(/\s+/g, " "));
  assert.match(report.receipt, /★/);
  assert.match(report.receipt, /৳/);
  assert.notEqual(report.wallet[1], before, "the wallet must pay out");
  await shot(page, "fare-dropoff-rating");
  // the wallet survives a reload.
  await page.reload();
  await page.locator(".dhaka-wallet").waitFor({ timeout: 90000 });
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 120000 });
  report.walletAfterReload = await page.locator(".dhaka-wallet .amount").textContent();
  if (report.walletAfterReload === "৳0") fail("the wallet did not survive a reload");
  await page.getByTestId("world").focus();
}

// hail a waiting cng on foot, haggle, ride to a named place on autopilot and
// pay from the wallet on arrival.
async function ride(page) {
  const stand = carStands.find((s) => s.id === "banani11");
  const [dx, dz] = along(stand.at);
  const lane = pilots.cng.lane + 1.2;
  const cng = [stand.at[0] + dz * lane, stand.at[1] - dx * lane];
  // park twelve metres short of the stand and get out.
  await teleport(page, [stand.at[0] - dx * 12, stand.at[1] - dz * 12], headingOf([dx, dz]));
  await page.waitForTimeout(800);
  await page.keyboard.press("e");
  await page.waitForFunction(() => document.querySelector("[data-testid=city-pose]").textContent.split(",")[6] === "1", null, { timeout: 8000 });
  // walk up until the driver can be called.
  await page.keyboard.down("w");
  try {
    await page.locator(".hail-call:not([hidden])").waitFor({ timeout: 8000 });
  } finally {
    await page.keyboard.up("w");
  }
  report.hailNear = await pose(page);
  report.cng = cng;
  const before = await page.locator(".dhaka-wallet .amount").textContent();
  await page.keyboard.press("e");
  await page.locator('.hail-talk[data-step="where"]').waitFor({ timeout: 5000 });
  // the nearest named place the driver agrees to.
  const places = page.locator(".hail-places [data-place]");
  const count = await places.count();
  for (let i = 0; i < count; i++) {
    await places.nth(i).click();
    if ((await page.locator(".hail-talk").getAttribute("data-step")) === "haggle") break;
    await page.locator('[data-talk="elsewhere"]').click();
  }
  await page.locator('.hail-talk[data-step="haggle"]').waitFor({ timeout: 3000 });
  report.haggleOpen = await page.locator(".hail-talk").innerText();
  await shot(page, "haggle-dialog");
  await page.locator('[data-talk="split"]').click();
  report.haggleCounter = await page.locator(".hail-line").innerText();
  if ((await page.locator(".hail-talk").getAttribute("data-step")) === "haggle") await page.locator('[data-talk="accept"]').click();
  await page.locator(".dhaka-hail[data-riding]").waitFor({ timeout: 8000 });
  report.deal = await page.locator(".hail-talk").innerText().catch(() => "");
  // fast-forward to x4 and look out from the passenger seat.
  await page.keyboard.press("f");
  await page.keyboard.press("f");
  await page.waitForTimeout(2500);
  await shot(page, "passenger-seat-view");
  // the middle of the seat view must show the street, not a panel of the vehicle.
  {
    const image = decodePng(await page.screenshot());
    const centre = measure(image, { x: (image.width * 5) / 12, y: (image.height * 5) / 12, width: image.width / 6, height: image.height / 6 });
    report.seatCentre = centre;
    const flat = blankReasons(centre);
    if (flat.length) fail("the seat view's centre is a flat colour: " + flat.join("; "));
  }
  report.rideBar = await page.locator(".hail-ride").innerText();
  await page.keyboard.press("c");
  await page.waitForTimeout(1200);
  await shot(page, "passenger-follow-view");
  await page.locator(".dhaka-hail[data-arrived]").waitFor({ timeout: 180000 });
  const paid = Number(await page.locator(".dhaka-hail").getAttribute("data-paid"));
  report.arrived = await page.locator(".dhaka-hail").getAttribute("data-arrived");
  await page.waitForFunction(() => document.querySelector("[data-testid=ride-input]").value === "", null, { timeout: 8000 });
  await page.waitForTimeout(600);
  const after = await page.locator(".dhaka-wallet .amount").textContent();
  report.rideWallet = [before, after, paid];
  const end = await pose(page);
  report.rideEnd = end;
  console.log("ride to", report.arrived, "paid", paid, before, "->", after);
  if (!(paid > 0)) fail("the ride was not paid for");
  const amount = (t) => Number(t.replace(/[^0-9]/g, ""));
  if (amount(before) - amount(after) !== paid) fail(`the wallet went from ${before} to ${after}, not down by ${paid}`);
  if (end[6] !== 1) fail("the passenger did not step off on foot");
  if (Math.hypot(end[0] - cng[0], end[1] - cng[1]) < 100) fail("the ride did not go anywhere");
}

async function flood(page) {
  const mohakhali = floods.find((f) => f.id === "mohakhali");
  await approach(page, mohakhali.at, 34);
  await page.waitForTimeout(500);
  report.dryKmh = await holdFor(page, "w", 2500);
  await page.locator(".daylight").click();
  const toggle = page.getByRole("button", { name: "Monsoon", exact: true });
  await toggle.click();
  await page.locator(".daylight").click();
  // the water rises over 45 s of driving time.
  const started = Date.now();
  await page.waitForFunction(
    () => /(^|;)f,128\.4,1234\.5,46,(0\.9\d*|1)(;|$)/.test(document.querySelector('[data-testid="hazards-input"]').value),
    null,
    { timeout: 120000, polling: 500 },
  );
  report.floodRiseMs = Date.now() - started;
  report.hazards = await page.getByTestId("hazards-input").inputValue();
  await approach(page, mohakhali.at, 34);
  await page.waitForTimeout(2500);
  await shot(page, "flooded-street");
  report.floodKmh = await holdFor(page, "w", 2500);
  console.log("dry", report.dryKmh, "km/h; flooded", report.floodKmh, "km/h");
  if (!(report.floodKmh < report.dryKmh * 0.75)) fail(`floodwater did not slow the car (${report.dryKmh} dry, ${report.floodKmh} flooded)`);
  await page.locator(".daylight").click();
  await toggle.click();
  await page.locator(".daylight").click();
}

async function race(page) {
  await page.getByTestId("world").focus();
  await page.keyboard.press("m");
  await page.locator(".series-panel:not([hidden])").waitFor({ timeout: 10000 });
  await page.locator('.event-rows [data-event="jheelloop"]').click();
  report.raceCard = await page.locator(".series-detail").innerText();
  await page.locator(".play-event").click();
  await page.locator('.timing[data-phase="ready"]').waitFor({ timeout: 20000 });
  await page.getByTestId("world").focus();
  await page.keyboard.down("w");
  await page.locator('.timing[data-phase="racing"]').waitFor({ timeout: 15000 });
  await page.waitForTimeout(3500);
  await page.keyboard.up("w");
  await shot(page, "race-hatirjheel-loop");
  report.raceTiming = await page.locator(".timing").innerText();
}

let error, page;
try {
  page = await open();
  await fares(page);
  await ride(page);
  await flood(page);
  await race(page);
} catch (e) {
  error = e;
  fail(e.stack || e.message);
  // what the screen and the app showed when the step failed.
  if (page) {
    report.failedApp = await page.locator(".dhaka-app").evaluate((el) => ({ state: el.dataset.state, text: el.innerText })).catch(() => null);
    report.failedRoom = await page.getByTestId("room").textContent().catch(() => null);
    await page.screenshot({ path: join(out, "failure.png") }).catch(() => {});
  }
} finally {
  await browser.close();
  report.finished = new Date().toISOString();
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
}
if (error || report.failures.length) {
  console.error(report.failures.length + " failure(s)");
  process.exit(1);
}
console.log("Dhaka fare, rating, flood and race checks passed.");
