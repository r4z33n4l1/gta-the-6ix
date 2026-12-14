// screenshots of the raised hatirjheel road decks in a built game: the water
// taxi passing under each one, each deck from its street approach, the car
// driven up onto it, and frames from the approach for the street traffic.
//
//   bun scene/dhaka/bridge-shots.mjs [url] [--out dir] [--before]
//
// it runs for about a quarter of an hour, so it runs in ci (the bridges step
// of the browser job), not on a shared machine.
//
// both legs board at police plaza with the ticket's select: toward fdc under
// the gulshan link and modhubag, toward gulshan lake under the link road and
// police plaza bridges. --before photographs a build from before these decks
// (no bridge start links); its gulshan lake leg, which had no "Under" status,
// is photographed every 3 s past the link road.
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { blankReasons, decodePng, measure } from "./pixels.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const before = args.includes("--before") && args.splice(args.indexOf("--before"), 1);
const out = resolve(flag("--out") || "target/ci/dhaka/bridges");
const url = args[0] || "http://127.0.0.1:8818/";
const KEY = "dhaka-drive";
await mkdir(out, { recursive: true });
const report = { url, before: !!before, shots: {}, statuses: [], failures: [] };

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

async function open(start) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript((key) => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour: 15 }));
      localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
    } catch {}
  }, KEY);
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  page.on("pageerror", (error) => report.failures.push(start + ": " + error.message));
  await page.goto(url + "?start=" + start);
  await page.locator(".road-view > canvas").first().waitFor({ timeout: 90000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 120000 });
  await page.getByTestId("world").focus();
  return page;
}

const SCENE_ONLY = "scene-only-for-shots";
async function shot(page, name) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(out, name + "-hud.png") });
  await page.addStyleTag({
    content: `body.${SCENE_ONLY} .road-view > :not(canvas), body.${SCENE_ONLY} .road-view ~ * { visibility: hidden !important; }`,
  });
  await page.evaluate((c) => document.body.classList.add(c), SCENE_ONLY);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const box = await page.locator(".road-view > canvas").first().boundingBox();
  const bytes = await page.screenshot({ path: join(out, name + ".png"), clip: box });
  await page.evaluate((c) => document.body.classList.remove(c), SCENE_ONLY);
  const blank = blankReasons(measure(decodePng(bytes)));
  report.shots[name] = { blank };
  if (blank.length) report.failures.push(name + " is blank: " + blank.join("; "));
  console.log("shot", name);
}

const status = (page) => page.locator(".rail-view:not([hidden]) .rail-status").innerText();
async function until(page, pattern, timeout, label) {
  const started = Date.now();
  for (;;) {
    const text = await status(page).catch(() => "");
    if (text && report.statuses.at(-1) !== label + ": " + text) report.statuses.push(label + ": " + text);
    if (pattern.test(text)) return text;
    if (Date.now() - started > timeout) throw Error(`${label}: waited ${timeout / 1000} s, status "${text}"`);
    await page.waitForTimeout(200);
  }
}

// ride a leg and photograph the boat from the shore and from its deck as it
// passes under each named bridge, or at the point it should, before the decks.
async function ride(start, bridges, end, name) {
  const page = await open(start);
  await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.transit === "water", null, { timeout: 60000 });
  // a ticket toward the other end of the line, chosen from the ride's select.
  await page.evaluate((end) => {
    const select = document.querySelector(".rail-view:not([hidden]) select");
    const option = [...select.options].find((o) => o.text.endsWith("to " + end));
    select.value = option.value;
    select.dispatchEvent(new Event("change"));
  }, end);
  await page.keyboard.press("c");
  await page.keyboard.press("c");
  await until(page, /^Next ·/, 120000, name + " leaves");
  for (const bridge of bridges) {
    const text = await until(page, new RegExp("^Under " + bridge.name + "|^At " + end), 900000, name + " to " + bridge.id).catch((e) => {
      report.failures.push(e.message);
      return "";
    });
    if (!text.startsWith("Under")) continue;
    await page.waitForTimeout(1200);
    await shot(page, (before ? "before-" : "") + "boat-under-" + bridge.id);
    await page.keyboard.press("c");
    await page.waitForTimeout(500);
    await shot(page, (before ? "before-" : "") + "boat-under-" + bridge.id + "-deck");
    await page.keyboard.press("c");
    await page.keyboard.press("c");
  }
  await page.context().close();
}

// a fixed number of frames along the leg, for a build with no "Under" status.
async function rideFrames(start, name, count, every = 12000, wait = 0) {
  const page = await open(start);
  if (start === "gulshan-avenue") {
    await page.waitForTimeout(2000);
    await page.keyboard.press("b");
  }
  await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.transit === "water", null, { timeout: 60000 });
  await page.keyboard.press("c");
  await page.keyboard.press("c");
  await until(page, /^Next ·/, 120000, name + " leaves");
  await page.waitForTimeout(wait);
  for (let i = 0; i < count; i++) {
    report.statuses.push(name + " " + i + ": " + (await status(page).catch(() => "")));
    await shot(page, "before-" + name + "-" + String(i).padStart(2, "0"));
    await page.waitForTimeout(every);
  }
  await page.context().close();
}

// from the street approach: the deck ahead, traffic over a few seconds, then
// drive up onto it.
async function approach(id) {
  const page = await open(id + "-bridge");
  await page.waitForTimeout(3000);
  await shot(page, id + "-from-street");
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(5000);
    await shot(page, id + "-traffic-" + i);
  }
  const highway = () => page.getByTestId("highway").innerText().catch(() => "");
  await page.keyboard.down("w");
  const started = Date.now();
  let top = 0;
  while (Date.now() - started < 30000) {
    const [lane, y] = (await highway()).split(",").map(Number);
    if (lane) top = Math.max(top, y);
    if (lane && y > 4) break;
    await page.waitForTimeout(100);
  }
  await page.keyboard.up("w");
  await page.keyboard.down("s");
  await page.waitForTimeout(900);
  await page.keyboard.up("s");
  report[id] = { highway: await highway(), top };
  await shot(page, id + "-car-on-deck");
  await page.context().close();
}

const decks = [
  { id: "modhubag", name: "Modhubag Bridge" },
  { id: "gulshan-link", name: "Hatirjheel Gulshan link bridge" },
  { id: "link-road", name: "Hatir Jheel Link Road bridge" },
  { id: "plaza-road", name: "Hatirjheel Police Plaza bridge" },
];
try {
  if (before) {
    await ride("boat", decks.slice(0, 2).reverse(), "FDC", "fdc");
    // about 310 m from police plaza to the two link road bridges.
    await rideFrames("boat", "plaza-leg", 14, 3000, 35000);
  } else {
    await ride("boat", decks.slice(0, 2).reverse(), "FDC", "fdc");
    await ride("boat", decks.slice(2), "Gulshan Lake", "plaza");
    for (const { id } of decks) await approach(id).catch((e) => report.failures.push(id + ": " + e.message));
  }
} finally {
  await browser.close();
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
if (report.failures.length) process.exit(1);
