// headless check of the built dhaka game: fixed camera screenshots that must
// hold a rendered scene, then a real drive with browser keys. run after
// `./play-city dhaka --build-only` and while the build is served on 8815,
// or let scene/dhaka/ci.mjs do both.
//
//   bun scene/dhaka/check.mjs [url] [--out dir]
//   bun scene/dhaka/check.mjs --self-test [--out dir]   detector only, no game
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { blankReasons, decodePng, difference, measure } from "./pixels.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const selfTest = args.includes("--self-test") && args.splice(args.indexOf("--self-test"), 1);
const out = resolve(flag("--out") || process.env.ARTIFACTS || "target/ci/dhaka/browser");
const url = args[0] || "http://127.0.0.1:8815/";
const KEY = "dhaka-drive";
const VIEWPORT = { width: 1280, height: 720 };
await mkdir(out, { recursive: true });

const report = { url, started: new Date().toISOString(), shots: {}, drive: null, failures: [] };
let calibrating = false;
const fail = (message) => {
  console.error(calibrating ? "detector:" : "FAIL", message);
  report.failures.push(message);
};

// the game draws with webgpu. a mac uses its gpu through metal; a linux runner
// has no gpu, so chromium (the full build, in new headless mode) gets
// swiftshader's vulkan for both webgpu and webgl.
const darwin = process.platform === "darwin";
const browser = await chromium.launch({
  headless: true,
  timeout: 120000,
  ...(darwin ? {} : { channel: "chromium" }),
  args: [
    ...(darwin
      ? ["--use-angle=metal"]
      : [
          "--enable-unsafe-swiftshader",
          "--enable-unsafe-webgpu",
          "--enable-features=Vulkan",
          "--use-vulkan=swiftshader",
          "--use-webgpu-adapter=swiftshader",
          "--use-angle=swiftshader",
          "--ignore-gpu-blocklist",
        ]),
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
  ],
});

// hide the hud and every overlay so the measured pixels are the webgl canvas only.
const SCENE_ONLY = "scene-only-for-check";
async function sceneShot(page, canvas, name) {
  await page.addStyleTag({
    content: `body.${SCENE_ONLY} .road-view > :not(canvas), body.${SCENE_ONLY} .road-view ~ * { visibility: hidden !important; }`,
  });
  await page.evaluate((c) => document.body.classList.add(c), SCENE_ONLY);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const box = await canvas.boundingBox();
  assert.ok(box && box.width > 100 && box.height > 100, "the 3d canvas must be visible, got " + JSON.stringify(box));
  const path = join(out, name + ".png");
  const bytes = await page.screenshot({ path, clip: box });
  await page.evaluate((c) => document.body.classList.remove(c), SCENE_ONLY);
  const image = decodePng(bytes);
  const whole = measure(image);
  // the centre of the 3d region: the middle third in each direction.
  const centre = measure(image, {
    x: image.width / 3,
    y: image.height / 3,
    width: image.width / 3,
    height: image.height / 3,
  });
  const reasons = [
    ...blankReasons(whole).map((r) => "canvas: " + r),
    ...blankReasons(centre).map((r) => "centre: " + r),
  ];
  report.shots[name] = { path, box, whole, centre, blank: reasons };
  console.log(name, JSON.stringify({ whole, centre }));
  if (reasons.length) fail(`${name} screenshot is blank (${reasons.join("; ")})`);
  return image;
}

async function hudShot(page, name) {
  const path = join(out, name + "-hud.png");
  await page.screenshot({ path });
  report.shots[name + "-hud"] = { path };
}

// render known canvases in the same browser to prove the detector separates
// blank from drawn pixels on real chromium screenshots.
async function detectorSelfTest() {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const cases = {
    "self-blank-webgl": `const gl = c.getContext("webgl2"); gl.clearColor(0.36, 0.55, 0.79, 1); gl.clear(gl.COLOR_BUFFER_BIT);`,
    "self-black": `c.getContext("2d").fillRect(0, 0, c.width, c.height);`,
    "self-drawn": `const g = c.getContext("2d"); for (let i = 0; i < 900; i++) { g.fillStyle = "hsl(" + ((i * 47) % 360) + "," + (30 + (i % 60)) + "%," + (20 + ((i * 7) % 60)) + "%)"; g.fillRect((i * 97) % c.width, (i * 61) % c.height, 8 + i % 40, 6 + (i * 3) % 30); }`,
    "self-hollow": `const g = c.getContext("2d"); for (let i = 0; i < 900; i++) { g.fillStyle = "hsl(" + (i * 47) % 360 + ",50%," + (20 + (i * 7) % 60) + "%)"; g.fillRect((i * 97) % c.width, (i * 61) % c.height, 8 + i % 40, 6 + (i * 3) % 30); } g.fillStyle = "#000"; g.fillRect(c.width / 4, c.height / 4, c.width / 2, c.height / 2);`,
  };
  const verdicts = {};
  calibrating = true;
  for (const [name, script] of Object.entries(cases)) {
    await page.setContent(
      `<body style="margin:0"><div class="road-view"><canvas width="1280" height="720"></canvas><div class="hud" style="position:absolute;top:0;left:0;font:40px sans-serif">HUD ${"x".repeat(40)}</div></div><script>{ const c = document.querySelector("canvas"); ${script} }</script></body>`,
    );
    const before = report.failures.length;
    await sceneShot(page, page.locator(".road-view > canvas"), name);
    verdicts[name] = report.failures.length > before ? "blank" : "drawn";
    report.failures.length = before;
  }
  calibrating = false;
  report.selfTest = verdicts;
  console.log("detector self test", verdicts);
  assert.deepEqual(verdicts, {
    "self-blank-webgl": "blank",
    "self-black": "blank",
    "self-drawn": "drawn",
    "self-hollow": "blank",
  });
  await page.close();
}

const pose = (page) =>
  page.getByTestId("city-pose").evaluate((el) => el.textContent.split(",").map(Number));
const speed = (page) => page.getByTestId("speed").evaluate((el) => Number(el.textContent));

async function open(mobile = false, hour = 15) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : VIEWPORT,
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1,
  });
  // a fixed afternoon and clear sky, so screenshots do not depend on the wall clock.
  await context.addInitScript(([key, hour]) => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour }));
      localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
    } catch {
      /* the check still runs; screenshots may vary */
    }
  }, [KEY, hour]);
  const origin = new URL(url);
  // the game must not reach outside the local server. block and report.
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    const local =
      ["data:", "blob:"].includes(target.protocol) ||
      target.origin === origin.origin ||
      (["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) && target.port === origin.port);
    if (local) return route.continue();
    fail("external request blocked: " + route.request().url());
    return route.abort();
  });
  await context.routeWebSocket("**/*", (socket) => {
    fail("unexpected socket: " + socket.url());
    socket.close();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  page.on("pageerror", (error) => fail("page error: " + (error.stack || error.message)));
  page.on("console", (message) => {
    if (message.type() === "error") fail("console error: " + message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) fail(response.url() + " " + response.status());
  });
  const logs = [];
  page.on("console", (message) => logs.push(message.type() + " " + message.text()));
  report[mobile ? "mobileConsole" : "console"] = logs;
  await page.goto(url);
  const canvas = page.locator(".road-view > canvas").first();
  await canvas.waitFor({ timeout: 90000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 120000 });
  await page.waitForFunction(() => document.querySelector("[data-testid=city-pose]")?.textContent?.includes(","), null, {
    timeout: 30000,
  });
  await page.getByTestId("world").focus();
  return { page, canvas };
}

async function frames(page) {
  return page.evaluate(async () => {
    const start = performance.now();
    let count = 0;
    while (performance.now() - start < 2000) {
      await new Promise(requestAnimationFrame);
      count++;
    }
    return Math.round(count / ((performance.now() - start) / 1000));
  });
}

async function holdUntil(page, keys, predicate, timeout, label) {
  for (const key of keys) await page.keyboard.down(key);
  const started = Date.now();
  try {
    while (Date.now() - started < timeout) {
      if (await predicate()) return Date.now() - started;
      await page.waitForTimeout(50);
    }
    throw Error(label + " did not happen within " + timeout + " ms");
  } finally {
    for (const key of keys) await page.keyboard.up(key);
  }
}

async function game() {
  const { page, canvas } = await open();
  const world = page.getByTestId("world");
  assert.equal(await world.getAttribute("data-city"), KEY, "the served build must be the dhaka game");
  const manifest = await page.evaluate(async () => (await fetch("/exact.json")).json());
  assert.equal(manifest.app.id, "com.exact." + KEY);
  const start = await pose(page);
  report.start = start;
  try {
    const { start: expected, heading } = await import("./courses.js");
    assert.ok(
      Math.hypot(start[0] - expected[0], start[1] - expected[1]) < 0.15 && Math.abs(start[2] - heading) < 0.01,
      `spawn ${start.slice(0, 3)} should match courses.js ${expected},${heading}`,
    );
  } catch (error) {
    if (error.code !== "ERR_MODULE_NOT_FOUND" && !/Cannot find module/.test(error.message)) throw error;
    fail("scene/dhaka/courses.js is missing, so the spawn cannot be checked");
  }
  const credits = page.locator(".dhaka-credit");
  await credits.waitFor();
  assert.ok((await credits.textContent()).includes("© OpenStreetMap contributors"));
  assert.ok((await credits.textContent()).includes("Google Open Buildings"), "credit the building heights");
  assert.ok(await page.evaluate(async () => {
    await document.fonts.ready;
    return [600, 700].every(weight => document.fonts.check(weight + ' 22px "Dhaka Bangla"', "ঢাকা"));
  }), "Bengali weights failed to load");
  const camera = await page.locator(".road-view").getAttribute("data-camera");
  report.camera = camera;
  // the fixed camera: the default view at the spawn after a settle.
  await page.waitForTimeout(1500);
  report.fps = await frames(page);
  console.log("frames per second", report.fps, "camera", camera);
  if (report.fps < Number(process.env.MIN_FPS || 5)) fail("the game rendered only " + report.fps + " frames per second");
  await hudShot(page, "spawn");
  const spawn = await sceneShot(page, canvas, "spawn");

  // drive: throttle to speed, steer right while moving, then brake to a stop.
  await world.focus();
  const accelerate = await holdUntil(page, ["w"], async () => (await speed(page)) > 20, 15000, "reaching 20 km/h");
  const fast = await pose(page);
  await hudShot(page, "driving");
  const turnStart = fast[2];
  await page.keyboard.down("w");
  await page.keyboard.down("d");
  await page.waitForTimeout(900);
  await page.keyboard.up("d");
  await page.keyboard.up("w");
  const turned = await pose(page);
  const stop = await holdUntil(page, ["Space"], async () => (await pose(page))[7] === 0, 10000, "braking to a stop");
  const end = await pose(page);
  const heading = Math.atan2(Math.sin(turned[2] - turnStart), Math.cos(turned[2] - turnStart));
  report.drive = {
    accelerateMs: accelerate,
    stopMs: stop,
    topKmh: Math.round(Math.max(fast[7], turned[7]) * 3.6),
    distance: +Math.hypot(end[0] - start[0], end[1] - start[1]).toFixed(2),
    headingChange: +heading.toFixed(3),
    onFoot: end[6],
    street: await page.locator(".street").first().textContent().catch(() => null),
    end,
  };
  console.log("drive", JSON.stringify(report.drive));
  if (report.drive.distance < 15) fail("the car moved only " + report.drive.distance + " m");
  if (Math.abs(heading) < 0.05) fail("steering right changed the heading by only " + heading.toFixed(3) + " rad");
  if (end[6] !== 0) fail("the player left the car during the drive");
  await page.waitForTimeout(800);
  await hudShot(page, "stopped");
  const stopped = await sceneShot(page, canvas, "stopped");
  report.drive.sceneChange = difference(spawn, stopped);
  if (report.drive.sceneChange < 0.05)
    fail("the view barely changed after driving (" + report.drive.sceneChange + " of pixels)");

  // back to the fixed camera at the spawn.
  await page.getByTestId("restart").click();
  await page.waitForFunction(
    (s) => {
      const p = document.querySelector("[data-testid=city-pose]").textContent.split(",").map(Number);
      return Math.hypot(p[0] - s[0], p[1] - s[1]) < 0.15 && p[7] === 0;
    },
    start,
    { timeout: 6000 },
  );
  await page.waitForTimeout(1500);
  await hudShot(page, "restart");
  const again = await sceneShot(page, canvas, "restart");
  report.restartChange = difference(spawn, again);
  console.log("restart differs from spawn by", report.restartChange);
  await page.locator(".daylight").click();
  const toggle = page.getByRole("button", { name: "Monsoon", exact: true });
  assert.equal(await page.locator('[data-sky="live"],[data-sky="snow"]').count(), 0);
  assert.equal(await page.getByRole("button", { name: "Live aircraft" }).count(), 0);
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".road-view").getAttribute("data-monsoon"), "true");
  await hudShot(page, "weather-panel");
  await page.locator(".daylight").click();
  await page.waitForTimeout(3500);
  await hudShot(page, "monsoon");
  const rain = await sceneShot(page, canvas, "monsoon");
  report.monsoonChange = difference(again, rain);
  if (report.monsoonChange < 0.05) fail("monsoon did not change the view");
  await page.locator(".daylight").click();
  await toggle.click();
  assert.equal(await page.locator(".road-view").getAttribute("data-monsoon"), "false");
  await page.locator(".daylight").click();
  // Ask the live regional graph for directions, then use the atlas's regular
  // Drive here control. This tests a second fixed camera outside the baked core.
  await page.locator(".journey-open").click();
  const destinations = page.locator(".journey-pick select");
  const pins = await destinations.locator("option").evaluateAll(options =>
    options.map(option => ({ label: option.textContent, value: option.value })));
  for (const name of ["Hatirjheel", "Tejgaon", "Dhanmondi", "Old Dhaka"]) {
    assert.ok(pins.some(pin => pin.label.includes(name)), "missing atlas destination " + name);
  }
  const target = pins.find(pin => pin.label.includes("Dhanmondi"));
  await destinations.selectOption(target.value);
  await hudShot(page, "atlas");
  await page.locator('[data-do="route"]').click();
  const guide = page.locator(".journey-guide");
  await guide.filter({ hasText: /km|\d+ m\b/ }).waitFor({ timeout: 45000 });
  report.route = await guide.innerText();
  console.log("Dhanmondi route", report.route);
  await guide.click();
  await destinations.selectOption(target.value);
  await page.locator('[data-do="drive"]').click();
  await page.waitForFunction((s) => {
    const p = document.querySelector("[data-testid=city-pose]").textContent.split(",").map(Number);
    return Math.hypot(p[0] - s[0], p[1] - s[1]) > 2000;
  }, start, { timeout: 20000 });
  await page.waitForTimeout(1800);
  await hudShot(page, "dhanmondi");
  await sceneShot(page, canvas, "dhanmondi");
  await page.context().close();

  const phone = await open(true);
  await phone.page.waitForTimeout(1500);
  // the osm link itself; the game points its href at the bundled map sources.
  const credit = phone.page.locator(".dhaka-credit a", { hasText: "OpenStreetMap" });
  await credit.waitFor();
  const rect = await credit.boundingBox();
  const screen = phone.page.viewportSize();
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= screen.width + 1 &&
    rect.y + rect.height <= screen.height + 1, "keep the attribution inside the phone screen");
  await hudShot(phone.page, "phone");
  await sceneShot(phone.page, phone.canvas, "phone");
  await phone.page.context().close();
}

// the hero mall from the atlas, then the icon: t looks at the parliament from
// there, and from gulshan 1 after dark, where only its skyline copy is in range.
async function landmarks() {
  const { page, canvas } = await open();
  await page.locator(".journey-open").click();
  const destinations = page.locator(".journey-pick select");
  const pins = await destinations.locator("option").evaluateAll((options) =>
    options.map((option) => ({ label: option.textContent, value: option.value })));
  const plaza = pins.find((pin) => pin.label.includes("Police Plaza"));
  assert.ok(plaza, "missing atlas destination Police Plaza Concord");
  await destinations.selectOption(plaza.value);
  await page.locator('[data-do="drive"]').click();
  await page.waitForFunction(() => {
    const p = document.querySelector("[data-testid=city-pose]").textContent.split(",").map(Number);
    return Math.hypot(p[0] - 849, p[1] - 113) < 120;
  }, null, { timeout: 20000 });
  await page.waitForTimeout(1800);
  await sceneShot(page, canvas, "police-plaza");
  await page.getByTestId("world").focus();
  await page.keyboard.press("t");
  await page.waitForTimeout(1500);
  report.lookAt = await page.locator(".road-view .look").first().textContent().catch(() => null);
  await sceneShot(page, canvas, "parliament-look");
  await page.context().close();

  const night = await open(false, 20.5);
  await night.page.waitForTimeout(1500);
  await night.page.getByTestId("world").focus();
  // the camera opens on its intro view; a short drive settles it behind the car
  // before t turns it to the parliament.
  await holdUntil(night.page, ["w"], async () => (await speed(night.page)) > 8, 15000, "pulling away at night");
  await holdUntil(night.page, ["Space"], async () => (await pose(night.page))[7] === 0, 10000, "stopping at night");
  await night.page.keyboard.press("t");
  await night.page.waitForTimeout(1500);
  await sceneShot(night.page, night.canvas, "parliament-night");
  await night.page.context().close();
}

let error;
try {
  await detectorSelfTest();
  if (!selfTest) {
    await game();
    await landmarks();
  }
} catch (e) {
  error = e;
  fail(e.stack || e.message);
} finally {
  await browser.close();
  report.finished = new Date().toISOString();
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log("artifacts in", out);
}
if (error || report.failures.length) {
  console.error(report.failures.length + " failure(s)");
  process.exit(1);
}
console.log(selfTest ? "Detector self test passed." : "Dhaka spawn, drive, stop and restart passed with rendered pixels.");
