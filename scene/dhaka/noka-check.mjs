// headless check of the noka in the built game: hire one from the majhi at
// the police plaza ghat on hatirjheel, run it north under a raised road deck,
// take the glass-bottomed dive to the lakebed, surface, come back alongside
// the ghat and step ashore. every step is photographed and must render.
//
//   bun scene/dhaka/noka-check.mjs [url] [--out dir] [--fps cpu-throttle]
//
// --fps 4 also samples frame rates (rowing and on the lakebed) at that cpu
// throttle, at dhaka street density.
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
const out = resolve(flag("--out") || "target/ci/dhaka/noka");
const throttle = Number(flag("--fps") || 0);
const url = args[0] || "http://127.0.0.1:8815/";
const KEY = "dhaka-drive";
await mkdir(out, { recursive: true });
const report = { url, started: new Date().toISOString(), shots: {}, steps: [], failures: [], fps: {} };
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
let shots = 0;
async function shot(page, name) {
  name = String(++shots).padStart(2, "0") + "-" + name;
  const canvas = page.locator(".road-view > canvas").first();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(out, name + "-hud.png") });
  await page.addStyleTag({
    content: `body.${SCENE_ONLY} .road-view > :not(canvas), body.${SCENE_ONLY} .road-view ~ * { visibility: hidden !important; }`,
  });
  await page.evaluate((c) => document.body.classList.add(c), SCENE_ONLY);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const box = await canvas.boundingBox();
  const path = join(out, name + ".png");
  const bytes = await page.screenshot({ path, clip: box });
  await page.evaluate((c) => document.body.classList.remove(c), SCENE_ONLY);
  const whole = measure(decodePng(bytes));
  const reasons = blankReasons(whole);
  report.shots[name] = { path, whole, blank: reasons };
  console.log(name, JSON.stringify(whole));
  if (reasons.length) fail(`${name} is blank (${reasons.join("; ")})`);
}

async function frames(page, label, cdp, ms = 5000) {
  const r = await page.evaluate(async (ms) => {
    const d = [];
    let last = performance.now();
    const t0 = last;
    while (performance.now() - t0 < ms) {
      await new Promise(requestAnimationFrame);
      const n = performance.now();
      d.push(n - last);
      last = n;
    }
    d.sort((a, b) => a - b);
    return { fps: Math.round(d.length / (ms / 1000)), p95: +d[Math.floor(d.length * 0.95)].toFixed(1) };
  }, ms);
  report.fps[label] = { cpu: throttle || 1, ...r };
  console.log("fps", label, JSON.stringify(r));
  void cdp;
}

const pose = async (page) => {
  const text = await page.evaluate(() => document.querySelector("[data-noka-pose]")?.dataset.nokaPose ?? "");
  const [x, z, hx, hz, speed, bumps] = text.split(",").map(Number);
  return { x, z, hx, hz, speed, bumps };
};
const state = (page) => page.evaluate(() => document.querySelector("[data-testid=world]")?.dataset.noka ?? "");
const under = (page) => page.evaluate(() => document.querySelector("[data-noka-under]")?.dataset.nokaUnder ?? "");

// steer with the keys the player has: W ahead, A and D to turn, S to brake.
// course: [[x, z], ...] from the game's own planner, run in the page.
async function steer(page, points, { until, slow = false, timeout = 240000 } = {}) {
  let next = 1;
  const held = new Set();
  const hold = async (key, on) => {
    if (on && !held.has(key)) await page.keyboard.down(key), held.add(key);
    if (!on && held.has(key)) await page.keyboard.up(key), held.delete(key);
  };
  const started = Date.now();
  try {
    for (;;) {
      const p = await pose(page);
      if (await until?.(p)) return p;
      if (Date.now() - started > timeout) throw Error(`steering timed out at ${p.x}, ${p.z} heading for turn ${next} of ${points.length}`);
      while (next < points.length - 1 && Math.hypot(points[next][0] - p.x, points[next][1] - p.z) < 12) next++;
      const [tx, tz] = points[next];
      const dx = tx - p.x,
        dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      const error = Math.atan2(p.hx * dz - p.hz * dx, p.hx * dx + p.hz * dz);
      await hold("d", error > 0.1);
      await hold("a", error < -0.1);
      const last = next === points.length - 1;
      const braking = (slow && last && d < 22 && p.speed > 1.2) || (last && d < 8);
      await hold("w", !braking && Math.abs(error) < 1.2);
      await hold("s", braking && p.speed > 0.6);
      await page.waitForTimeout(80);
    }
  } finally {
    // a closed page must not hide the error that closed it.
    for (const k of [...held]) await page.keyboard.up(k).catch(() => {});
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
    throw error;
  }
}

async function main() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript((key) => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour: 15 }));
      localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
      localStorage.setItem("dhaka-street-density", "dhaka");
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
  const cdp = await context.newCDPSession(page);
  page.on("pageerror", (error) => fail("page error: " + (error.stack || error.message)));
  page.on("crash", () => fail("the page crashed"));
  page.on("console", (message) => {
    if (message.type() === "error") fail("console error: " + message.text());
  });
  // the dive's module must load only when diving.
  const loaded = [];
  page.on("request", (r) => loaded.push(new URL(r.url()).pathname));
  await page.goto(url + "?start=noka");
  await page.locator(".road-view > canvas").first().waitFor({ timeout: 90000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 120000 });
  await page.getByTestId("world").focus();
  const wallet = () => page.locator(".dhaka-wallet .amount").innerText().then((t) => Number(t.replace(/[^\d]/g, "")));

  await step("hire at the police plaza ghat", async () => {
    await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.noka === "talk", null, { timeout: 60000 });
    const talk = page.locator(".noka-talk");
    assert.match(await talk.innerText(), /Police Plaza Ghat/);
    assert.match(await talk.innerText(), /নৌকা/);
    await shot(page, "majhi-at-the-ghat");
    report.walletBefore = await wallet();
    await page.locator('.noka-talk [data-variant="motor"]').click();
    await page.locator('.noka-talk [data-mode="self"]').click();
    await page.locator('.noka-talk [data-talk="split"]').click();
    if ((await talk.getAttribute("data-step")) === "haggle") await page.locator('.noka-talk [data-talk="accept"]').click();
    await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.noka === "row", null, { timeout: 30000 });
    report.paid = Number(await page.locator(".dhaka-noka").getAttribute("data-paid"));
    await page.waitForTimeout(600);
    report.walletAfter = await wallet();
    assert.ok(report.paid > 0, "nothing was paid");
    assert.equal(report.walletBefore - report.walletAfter, report.paid, "the wallet was not charged the agreed hire");
    assert.equal(await page.getByTestId("world").getAttribute("data-transit"), "noka");
    await page.getByTestId("world").focus();
    await shot(page, "aboard-the-noka");
  });

  // the game's own planner, in the page, gives the course through the decks.
  const plan = (from, to) =>
    page.evaluate(
      async ([from, to]) => {
        const P = await import(new URL("deck/noka-physics.js", document.baseURI).href);
        const W = await import(new URL("deck/noka-water.js", document.baseURI).href);
        const c = P.planCourse(W.nokaWaters(), from, to, "motor");
        return c?.points ?? null;
      },
      [from, to],
    );

  await step("run north under a raised hatirjheel deck", async () => {
    const start = await pose(page);
    const points = await plan([start.x, start.z], [600, -148.5]);
    assert.ok(points, "no course toward gulshan lake");
    if (throttle) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
      await page.keyboard.down("w");
      await frames(page, "rowing (shallow engine)", cdp);
      await page.keyboard.up("w");
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
    let photographed = "";
    await steer(page, points, {
      until: async (p) => {
        const deck = await under(page);
        if (/link-road|plaza-road/.test(deck) && !photographed) {
          photographed = deck;
          // look back at the deck overhead from the bow's camera, then on.
          await shot(page, "under-" + deck.replace("hatirjheel-", ""));
          report.under = deck;
        }
        return photographed && !deck && p.x < 770;
      },
    });
    assert.ok(photographed, "the noka never passed under a raised deck");
    await shot(page, "beyond-the-deck");
    const p = await pose(page);
    report.bumpsOut = p.bumps;
  });

  await step("dive to the lakebed and surface", async () => {
    assert.ok(!loaded.some((path) => path.endsWith("/underwater.js")), "the dive loaded before diving");
    // stop, then dive.
    await page.keyboard.down("s");
    await page.waitForFunction(() => Number(document.querySelector("[data-noka-pose]")?.dataset.nokaPose.split(",")[4]) < 1.2, null, { timeout: 30000 });
    await page.keyboard.up("s");
    await page.waitForFunction(() => !document.querySelector('.noka-hud [data-noka="dive"]')?.disabled, null, { timeout: 30000 });
    await page.keyboard.press("v");
    await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.noka === "dive", null, { timeout: 30000 });
    assert.ok(loaded.some((path) => path.endsWith("/underwater.js")), "the dive's module never loaded");
    await page.waitForFunction(() => ["touring", "exploring"].includes(document.querySelector("[data-dive]")?.dataset.dive), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await shot(page, "lakebed");
    if (throttle) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
      await frames(page, "underwater", cdp);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
    await page.waitForTimeout(7000);
    await shot(page, "lakebed-tour");
    // look around, then drive the bell a little.
    await page.keyboard.down("d");
    await page.waitForTimeout(1500);
    await page.keyboard.up("d");
    await page.keyboard.down("w");
    await page.waitForTimeout(2500);
    await page.keyboard.up("w");
    report.lakebed = await page.locator(".dive-hud").innerText();
    await shot(page, "lakebed-bell");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("[data-testid=world]")?.dataset.noka === "row", null, { timeout: 30000 });
    await page.waitForTimeout(800);
    await shot(page, "surfaced");
  });

  await step("come alongside the ghat and step ashore", async () => {
    const p = await pose(page);
    const points = await plan([p.x, p.z], [925.74, 93.15]);
    assert.ok(points, "no course back to the ghat");
    await steer(page, points, {
      slow: true,
      until: async () => page.evaluate(() => !document.querySelector('.noka-hud [data-noka="dock"]')?.disabled),
    });
    await page.keyboard.down("s");
    await page.waitForTimeout(400);
    await page.keyboard.up("s");
    await shot(page, "alongside-the-ghat");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("[data-testid=world]")?.dataset.transit, null, { timeout: 30000 });
    report.ashore = await page.locator(".dhaka-noka").getAttribute("data-ashore");
    assert.equal(report.ashore, "ghat:plaza");
    await page.waitForTimeout(2500);
    report.arrival = await page.getByTestId("city-pose").innerText().catch(() => "");
    await shot(page, "ashore");
    // the m map marks the ghats.
    await page.getByTestId("world").focus();
    await page.keyboard.press("m");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(out, String(++shots).padStart(2, "0") + "-map-ghats.png") });
  });
  await context.close();
}

try {
  await main();
} catch {
  /* recorded by step() */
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
console.log("The noka was hired, ran under a raised deck, dived, surfaced, docked and was left at the ghat.");
