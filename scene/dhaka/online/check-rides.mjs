// two browsers against a local relay (never the public site): player A rides
// the hatirjheel water taxi from police plaza to rampura, then hails a cng at
// banani 11, fast-forwards it ×4 and gets off far from the car. player B, in
// the same private room, must still see A, A must stay connected, and the
// relay must not have dropped a single pose. screenshots and a report land in
// artifacts/dhaka/online/rides/.
//
//   bun scene/dhaka/online/check-rides.mjs --dist path/to/web-dist
//
// the web-dist comes from CI (`gh run download`): the game is never built here.
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { serveOnline } from "./serve-online.mjs";
import { jetties } from "../deck/water-routes.js";
import { carStands } from "../deck/fare-places.js";

const repo = resolve(import.meta.dir, "../../..");
const exact = process.env.EXACT || join(repo, ".exact/checkout");
const { chromium } = await import(join(exact, "node_modules/playwright-core/index.mjs"));
const arg = name => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dist = arg("dist");
if (!dist) throw Error("usage: bun scene/dhaka/online/check-rides.mjs --dist path/to/web-dist [--out dir]");
const out = resolve(arg("out") || join(repo, "artifacts/dhaka/online/rides"));
await mkdir(out, { recursive: true });
const KEY = "dhaka-drive";
const report = { started: new Date().toISOString(), steps: [], failures: [], samples: [] };
const step = (name, detail = {}) => {
  console.log("✓", name, Object.keys(detail).length ? JSON.stringify(detail) : "");
  report.steps.push({ name, at: Date.now(), ...detail });
};

const served = await serveOnline({ dist, relayVars: { DHAKA_STATS: "1" } });
// the one socket host's counters (the fixture answers a list, one per host).
const stats = () => fetch(served.relay.base + "/__stats").then(r => r.json()).then(rows => rows[0] ?? {}).catch(() => ({}));
const browser = await chromium.launch({
  headless: true,
  args: [
    process.platform === "darwin" ? "--use-angle=metal" : "--enable-unsafe-swiftshader",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
  ],
});

async function guest(name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(key => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour: 15 }));
      localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
    } catch {
      /* screenshots may vary */
    }
  }, KEY);
  const origin = new URL(served.base).origin;
  await context.route("**/*", route => {
    const target = new URL(route.request().url());
    if (["data:", "blob:"].includes(target.protocol) || target.origin === origin) return route.continue();
    report.failures.push(name + ": external request blocked " + target.href);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  page.on("pageerror", error => report.failures.push(name + ": page error " + error.message));
  await page.goto(served.base + "/");
  await page.locator(".road-view > canvas").first().waitFor({ timeout: 120_000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 180_000 });
  await page.waitForFunction(() => document.querySelector("[data-testid=city-pose]")?.textContent?.includes(","), null, { timeout: 60_000 });
  return { name, page };
}

async function goOnline({ page, name }) {
  await page.locator(".dhaka-online-toggle").click();
  await page.locator("#dhaka-online-name").fill(name);
  await page.locator(".dhaka-online-picker .dhaka-online-submit").first().click();
  await page.locator(".dhaka-online[data-connected]").waitFor({ timeout: 30_000 });
}

const pose = page => page.getByTestId("city-pose").evaluate(el => el.textContent.split(",").map(Number));
async function teleport(page, [x, z], heading) {
  await page.evaluate(([x, z, h]) => {
    const field = document.querySelector('[data-testid="race-grid"]');
    field.value = [x.toFixed(2), z.toFixed(2), h.toFixed(5)].join(",");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }, [x, z, heading]);
  await page.waitForFunction(([x, z]) => {
    const p = document.querySelector("[data-testid=city-pose]").textContent.split(",").map(Number);
    return Math.hypot(p[0] - x, p[1] - z) < 3;
  }, [x, z], { timeout: 10_000 });
  await page.getByTestId("world").focus();
}
// try a few spots around a target until the simulation accepts one.
async function near(page, [x, z], heading) {
  for (const [dx, dz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [8, 8], [-8, -8]]) {
    try {
      await teleport(page, [x + dx, z + dz], heading);
      return [x + dx, z + dz];
    } catch {
      /* obstructed */
    }
  }
  throw Error("no clear spot near " + x + "," + z);
}

// road directions from the survey, so a teleport faces along the street.
const survey = await Bun.file(join(import.meta.dir, "../dhaka.json")).json();
const roads = survey.roads.map(r => r.points.map(([x, y]) => [x, -y]));
function along(at) {
  let best = null, bestD = Infinity;
  for (const points of roads) {
    for (let i = 1; i < points.length; i++) {
      const [p, q] = [points[i - 1], points[i]];
      const dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const t = Math.max(0, Math.min(1, ((at[0] - p[0]) * dx + (at[1] - p[1]) * dz) / (len * len)));
      const d = Math.hypot(p[0] + dx * t - at[0], p[1] + dz * t - at[1]);
      if (d < bestD) {
        bestD = d;
        best = [dx / len, dz / len];
      }
    }
  }
  return best;
}
const headingOf = ([dx, dz]) => Math.atan2(dx, -dz);

// the ride app's header overlaps the online sheet's lower buttons in this
// build, so the sheet's buttons are pressed through the dom.
const shot = (page, file) => page.screenshot({ path: join(out, file) });
let failed = null;
const deadline = setTimeout(() => {
  console.error("FAIL: the check took longer than 14 minutes");
  process.exit(1);
}, 840_000);
// what B sees of A, and whether A is still connected, every 2 s.
let watching = true;
async function watch(a, b) {
  let missing = 0;
  while (watching) {
    const sample = {
      at: Date.now(),
      aConnected: await a.page.locator(".dhaka-online[data-connected]").count().catch(() => -1),
      aStatus: await a.page.locator(".dhaka-online-status").textContent().catch(() => ""),
      bStatus: await b.page.locator(".dhaka-online-status").textContent().catch(() => ""),
      // B's roster row for A: absent, present, or present and away.
      bRow: await b.page.evaluate(() => {
        const row = [...document.querySelectorAll(".dhaka-online-sheet li")].find(li => li.textContent.startsWith("Water Taxi Wali"));
        return row ? (row.hasAttribute("data-away") ? "away" : "here") : "missing";
      }).catch(() => "?"),
      transit: await a.page.getByTestId("world").getAttribute("data-transit").catch(() => null),
      riding: await a.page.locator(".dhaka-hail").getAttribute("data-riding").catch(() => null),
      ...(await stats().then(s => ({ rejected: s.rejected, kicked: s.kicked, seats: s.seats, poses: s.poses }))),
    };
    report.samples.push(sample);
    if (!sample.aConnected) report.failures.push("A disconnected: " + sample.aStatus);
    if (sample.rejected || sample.kicked) report.failures.push("the relay dropped " + sample.rejected + " poses and kicked " + sample.kicked);
    // a moment off the roster is reported; a gap longer than a few seconds fails.
    missing = sample.bRow === "missing" ? missing + 1 : 0;
    if (missing >= 3) report.failures.push("B lost A from the roster: " + sample.bStatus);
    await Bun.sleep(2000);
  }
}

try {
  const a = await guest("Water Taxi Wali");
  const b = await guest("Rickshaw Raja");
  await goOnline(a);
  await goOnline(b);
  // a private room: friends see each other anywhere in the city.
  await a.page.locator(".dhaka-online-toggle").click();
  await a.page.locator(".dhaka-online-friends").evaluate(el => el.click());
  await a.page.locator(".dhaka-online-create").evaluate(el => el.click());
  await a.page.waitForFunction(() => /-/.test(document.querySelector(".dhaka-online-code")?.textContent ?? ""), null, { timeout: 20_000 });
  const code = (await a.page.locator(".dhaka-online-code").textContent()).trim();
  await a.page.locator(".dhaka-online-friends-dialog .dhaka-online-submit").evaluate(el => el.click());
  await a.page.locator(".dhaka-online[data-room][data-connected]").waitFor({ timeout: 30_000 });
  await b.page.locator(".dhaka-online-toggle").click();
  await b.page.locator(".dhaka-online-friends").evaluate(el => el.click());
  await b.page.locator("#dhaka-friends-code").fill(code);
  await b.page.locator(".dhaka-online-friends-dialog .dhaka-online-submit").evaluate(el => el.click());
  await b.page.locator(".dhaka-online[data-room][data-connected]").waitFor({ timeout: 30_000 });
  for (const g of [a, b]) {
    await g.page.waitForFunction(() => /1 friend/.test(document.querySelector(".dhaka-online-status")?.textContent ?? ""), null, { timeout: 20_000 });
    // the sheet closed on joining; escape now would pause the game.
    await g.page.getByTestId("world").focus();
  }
  step("both in a room", { status: await b.page.locator(".dhaka-online-status").textContent() });
  const watcher = watch(a, b);

  // the water taxi between police plaza and rampura, from whichever end has
  // the jetty (not a bus stop) as its nearest boarding point.
  let from = null;
  for (const id of ["police-plaza", "rampura", "gulshan-lake"]) {
    const jetty = jetties.find(j => j.id === id);
    await near(a.page, jetty.landing.slice(0, 2), jetty.landing[2]);
    await a.page.waitForTimeout(1500);
    await shot(a.page, "a-at-" + id + ".png");
    const water = await a.page.waitForFunction(() => /^water:/.test(document.querySelector("[data-transit-near]")?.dataset.transitNear ?? ""),
      null, { timeout: 6000 }).then(() => true, () => false);
    report.boardingPoints = [...(report.boardingPoints ?? []),
      { id, landing: jetty.landing, pose: (await pose(a.page)).slice(0, 8),
        near: await a.page.evaluate(() => document.querySelector("[data-transit-near]")?.dataset.transitNear ?? null),
        button: await a.page.evaluate(() => [...document.querySelectorAll("[title*='(B)']")].map(b => b.title)) }];
    if (water) {
      from = jetty;
      break;
    }
  }
  if (!from) throw Error("no jetty was the nearest boarding point: " + JSON.stringify(report.boardingPoints));
  await a.page.keyboard.press("b");
  await a.page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.transit === "water", null, { timeout: 10_000 });
  await a.page.getByTestId("world").focus();
  step("boarded the water taxi", { line: await a.page.locator(".water-view strong").textContent() });
  // once under way, ask to get off at the next jetty.
  await a.page.waitForFunction(name => {
    const text = document.querySelector(".water-alight")?.textContent ?? "";
    return text.startsWith("Get off at ") && !text.endsWith(" next") && !text.endsWith(name);
  }, from.name, { timeout: 300_000 });
  const to = { name: (await a.page.locator(".water-alight").textContent()).replace("Get off at ", "") };
  await a.page.locator(".water-alight").click();
  await a.page.waitForTimeout(2000);
  await shot(a.page, "a-water-taxi.png");
  await shot(b.page, "b-sees-a-on-the-boat.png");
  await a.page.waitForFunction(() => !document.querySelector("[data-testid=world]")?.dataset.transit, null, { timeout: 300_000 });
  await a.page.waitForTimeout(1500);
  const ashore = await pose(a.page);
  step("ashore at " + to.name, { at: ashore.slice(0, 2).map(Math.round), walking: ashore[6] });

  // a hired cng from banani 11, on ×4, off wherever the driver agrees to go.
  const stand = carStands.find(s => s.id === "banani11");
  const [dx, dz] = along(stand.at);
  await near(a.page, [stand.at[0] - dx * 12, stand.at[1] - dz * 12], headingOf([dx, dz]));
  await a.page.waitForTimeout(800);
  const car = await pose(a.page);
  await a.page.keyboard.press("e");
  await a.page.waitForFunction(() => document.querySelector("[data-testid=city-pose]").textContent.split(",")[6] === "1", null, { timeout: 8000 });
  await a.page.keyboard.down("w");
  try {
    await a.page.locator(".hail-call:not([hidden])").waitFor({ timeout: 15_000 });
  } finally {
    await a.page.keyboard.up("w");
  }
  await a.page.keyboard.press("e");
  await a.page.locator('.hail-talk[data-step="where"]').waitFor({ timeout: 5000 });
  const places = a.page.locator(".hail-places [data-place]");
  const count = await places.count();
  // the furthest place the driver agrees to, so the car is left well behind.
  for (let i = count - 1; i >= 0; i--) {
    await places.nth(i).click();
    if ((await a.page.locator(".hail-talk").getAttribute("data-step")) === "haggle") break;
    await a.page.locator('[data-talk="elsewhere"]').click();
  }
  await a.page.locator('.hail-talk[data-step="haggle"]').waitFor({ timeout: 3000 });
  await a.page.locator('[data-talk="accept"]').click();
  await a.page.locator(".dhaka-hail[data-riding]").waitFor({ timeout: 8000 });
  await a.page.keyboard.press("f");
  await a.page.keyboard.press("f");
  step("riding a cng on ×4", { bar: (await a.page.locator(".hail-ride").innerText()).replace(/\s+/g, " ") });
  await a.page.waitForTimeout(4000);
  await shot(b.page, "b-sees-a-in-the-cng.png");
  await a.page.locator(".dhaka-hail[data-arrived]").waitFor({ timeout: 300_000 });
  await a.page.waitForFunction(() => document.querySelector("[data-testid=ride-input]").value === "", null, { timeout: 10_000 });
  // walk on a little: the car is far behind.
  await a.page.keyboard.down("w");
  await a.page.waitForTimeout(3000);
  await a.page.keyboard.up("w");
  await a.page.waitForTimeout(6000);
  const off = await pose(a.page);
  const fromCar = Math.round(Math.hypot(off[0] - car[0], off[1] - car[1]));
  step("off the cng", { arrived: await a.page.locator(".dhaka-hail").getAttribute("data-arrived"), metresFromCar: fromCar, walking: off[6] });
  if (fromCar < 400) report.failures.push("the cng ride ended only " + fromCar + " m from the car");
  await shot(a.page, "a-off-the-cng.png");
  await b.page.locator(".dhaka-online-toggle").click();
  await shot(b.page, "b-roster.png");
  const row = await b.page.locator(".dhaka-online-sheet li", { hasText: "Water Taxi Wali" }).first();
  report.bRow = { text: await row.innerText(), away: await row.getAttribute("data-away") };
  if (report.bRow.away !== null) report.failures.push("B sees A as away after the rides");
  watching = false;
  await watcher;
  const final = await stats();
  report.relay = final;
  step("relay counters", { rejected: final.rejected, kicked: final.kicked, poses: final.poses, seats: final.seats });
  if (final.rejected || final.kicked) report.failures.push("the relay rejected " + final.rejected + " and kicked " + final.kicked);
} catch (error) {
  failed = error;
  report.failures.push(String(error.stack || error));
} finally {
  watching = false;
  await writeFile(join(out, "check-rides.json"), JSON.stringify(report, null, 2));
  await browser.close();
  await Promise.race([served.stop(), Bun.sleep(15_000)]);
  clearTimeout(deadline);
}
if (report.failures.length) {
  console.error("FAIL\n" + [...new Set(report.failures)].slice(0, 20).join("\n"));
  process.exit(1);
}
console.log("rides check passed; screenshots in " + out);
if (failed) throw failed;
