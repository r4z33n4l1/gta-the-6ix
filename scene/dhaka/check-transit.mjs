// headless check of dhaka's transit in the built game: ride mrt line 6 from
// karwan bazar, a dhaka chaka bus from gulshan 1, the water taxi under the
// raised gulshan link bridge, and drive the banani ramp up the elevated
// expressway. each opens from a start link and must render a scene.
//
//   bun scene/dhaka/check-transit.mjs [url] [--out dir]
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { blankReasons, decodePng, measure } from "./pixels.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const out = resolve(flag("--out") || "target/ci/dhaka/transit");
const url = args[0] || "http://127.0.0.1:8815/";
const KEY = "dhaka-drive";
await mkdir(out, { recursive: true });
const report = { url, started: new Date().toISOString(), shots: {}, steps: [], failures: [] };
const fail = (message) => {
  console.error("FAIL", message);
  report.failures.push(message);
};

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

const SCENE_ONLY = "scene-only-for-check";
async function shot(page, name, { hud = true } = {}) {
  const canvas = page.locator(".road-view > canvas").first();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  if (hud) await page.screenshot({ path: join(out, name + "-hud.png") });
  await page.addStyleTag({
    content: `body.${SCENE_ONLY} .road-view > :not(canvas), body.${SCENE_ONLY} .road-view ~ * { visibility: hidden !important; }`,
  });
  await page.evaluate((c) => document.body.classList.add(c), SCENE_ONLY);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const box = await canvas.boundingBox();
  const path = join(out, name + ".png");
  const bytes = await page.screenshot({ path, clip: box });
  await page.evaluate((c) => document.body.classList.remove(c), SCENE_ONLY);
  const image = decodePng(bytes);
  const whole = measure(image);
  const reasons = blankReasons(whole);
  report.shots[name] = { path, whole, blank: reasons };
  console.log(name, JSON.stringify(whole));
  if (reasons.length) fail(`${name} is blank (${reasons.join("; ")})`);
}

async function open(start) {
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
  page.on("pageerror", (error) => fail(start + " page error: " + (error.stack || error.message)));
  page.on("console", (message) => {
    if (message.type() === "error") fail(start + " console error: " + message.text());
  });
  await page.goto(url + "?start=" + start);
  await page.locator(".road-view > canvas").first().waitFor({ timeout: 90000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 120000 });
  await page.getByTestId("world").focus();
  return page;
}

const status = (page) => page.locator(".rail-view:not([hidden]) .rail-status").innerText();
const seen = (report.statuses = []);
async function until(page, pattern, timeout, label) {
  const started = Date.now();
  for (;;) {
    const text = await status(page).catch(() => "");
    if (text && !seen.at(-1)?.endsWith(text)) seen.push(Math.round((Date.now() - started) / 1000) + "s " + label + ": " + text);
    if (pattern.test(text)) return text;
    if (Date.now() - started > timeout) throw Error(`${label}: waited ${timeout / 1000} s, status "${text}"`);
    await page.waitForTimeout(250);
  }
}
async function step(name, run) {
  const started = Date.now();
  try {
    await run();
    report.steps.push({ name, ok: true, seconds: (Date.now() - started) / 1000 });
  } catch (error) {
    report.steps.push({ name, ok: false, error: error.message });
    fail(name + ": " + (error.stack || error.message));
  }
}

async function metro() {
  const page = await open("mrt");
  const world = page.getByTestId("world");
  await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.transit === "metro", null, { timeout: 30000 });
  assert.match(await page.locator(".ride-view .rail-info strong").innerText(), /Motijheel|Uttara/);
  // a train pulls in to the platform; the trackside view stands on it.
  await until(page, /Doors open at Karwan Bazar/, 60000, "train at karwan bazar");
  await page.waitForTimeout(1500);
  await shot(page, "metro-platform");
  await until(page, /^Next ·/, 60000, "train leaves");
  await page.waitForTimeout(7000);
  assert.match(await page.locator(".ride-angle").innerText(), /Follow/);
  await shot(page, "metro-viaduct");
  await page.keyboard.press("c");
  assert.match(await page.locator(".ride-angle").innerText(), /Cab/);
  await page.waitForTimeout(800);
  await shot(page, "metro-cab");
  // trackside at the next station as the train runs in, then get off there.
  await page.keyboard.press("c");
  await until(page, /^At /, 180000, "next station");
  await shot(page, "metro-trackside");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !document.querySelector("[data-testid=world]")?.dataset.transit, null, { timeout: 60000 });
  report.metroArrival = await page.getByTestId("city-pose").innerText();
  void world;
  await page.context().close();
}

async function bus() {
  const page = await open("bus");
  await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.transit === "bus", null, { timeout: 30000 });
  await until(page, /Doors open at /, 60000, "bus at the stop");
  await page.waitForTimeout(1500);
  await shot(page, "bus-stop");
  await until(page, /^Next ·/, 60000, "bus leaves");
  await page.waitForTimeout(4000);
  await shot(page, "bus-follow");
  await page.keyboard.press("c");
  await page.waitForTimeout(600);
  await shot(page, "bus-front");
  await page.keyboard.press("Escape");
  await page.context().close();
}

async function boat() {
  const page = await open("boat");
  await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.transit === "water", null, { timeout: 30000 });
  // the shore view, low over the water beside the boat.
  await page.keyboard.press("c");
  await page.keyboard.press("c");
  // the water taxi's status does not always name the bridge it is under, so
  // photograph the leg to gulshan lake, which passes under the raised gulshan
  // link deck, every 12 s from the shore.
  await until(page, /^Next · Gulshan Lake/, 120000, "taxi leaves police plaza");
  for (let i = 0; i < 24; i++) {
    const text = await status(page).catch(() => "");
    if (/^At Gulshan Lake/.test(text)) break;
    await shot(page, "boat-" + String(i).padStart(2, "0"), { hud: /Under/.test(text) });
    report.boat = (report.boat ?? []).concat(i + ": " + text);
    await page.waitForTimeout(12000);
  }
  await page.context().close();
}

async function expressway() {
  const page = await open("expressway");
  const highway = () => page.getByTestId("highway").innerText().catch(() => "");
  await page.waitForTimeout(2500);
  await page.keyboard.down("w");
  const started = Date.now();
  let deck = 0;
  while (Date.now() - started < 60000) {
    const [lane, y] = (await highway()).split(",").map(Number);
    if (lane && y > 9) {
      deck = y;
      break;
    }
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1500);
  await page.keyboard.up("w");
  report.expressway = await highway();
  assert.ok(deck > 9, "the car never climbed onto the expressway deck: " + report.expressway);
  await shot(page, "expressway");
  // the transit layer on the m map.
  await page.keyboard.press("m");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, "map-transit.png") });
  await page.context().close();
}

try {
  await step("metro", metro);
  await step("bus", bus);
  await step("expressway", expressway);
  await step("boat", boat);
} finally {
  await browser.close();
  report.finished = new Date().toISOString();
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log("artifacts in", out);
}
if (report.failures.length) {
  console.error(report.failures.length + " failure(s)");
  process.exit(1);
}
console.log("Dhaka metro, bus, boat and expressway rides passed with rendered pixels.");
