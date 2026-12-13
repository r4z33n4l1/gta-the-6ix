// run after launching play-city. all input is sent through the visible controls.
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";

const city = process.argv[2];
const url = {
  beirut: "http://127.0.0.1:8785/",
  dubai: "http://127.0.0.1:8795/",
  sf: "http://127.0.0.1:8805/",
  dhaka: "http://127.0.0.1:8815/",
}[city];
assert.ok(url, "expected beirut, dubai, sf or dhaka");
const { start, heading } = await import("../" + city + "/courses.js");
const browser = await chromium.launch({
  headless: true,
  args: ["--use-angle=metal", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
});
const failures = [];
const pose = (page) => page.getByTestId("city-pose").evaluate((el) => el.textContent.split(",").map(Number));
async function capture(page, name) {
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, city + "-" + name + ".jpg"), quality: 95 });
}
async function open(mobile) {
  const page = await browser.newPage(
    mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 } },
  );
  function fail(msg) {
    console.error(msg);
    failures.push(msg);
  }
  page.on("pageerror", (error) => fail(error.stack));
  page.on("console", (message) => {
    if (message.type() === "error") fail(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) fail(response.url() + " " + response.status());
    if (city === "dubai" && response.url().includes("lebanon")) fail("shared city assets");
  });
  await page.goto(url);
  await page.locator(".road-view .events, .loading button").first().waitFor({ timeout: 90000 });
  await page.waitForFunction(
    () => !document.querySelector(".loading") || document.querySelector(".loading button"),
    null,
    { timeout: 60000 },
  );
  assert.deepEqual(failures, []);
  await page.getByTestId("world").focus();
  await page.waitForTimeout(900);
  await capture(page, mobile ? "mobile" : "start");
  assert.equal(await page.getByTestId("world").getAttribute("data-city"), city + "-drive");
  const [x, z, h] = await pose(page);
  assert.ok(Math.hypot(x - start[0], z - start[1]) < 0.15 && Math.abs(h - heading) < 0.01);
  assert.equal(await page.getByTestId("plane").isVisible(), true);
  return page;
}
async function fly(page, mobile) {
  const before = await pose(page);
  const toggle = () => (mobile ? page.getByTestId("plane").tap() : page.keyboard.press("f"));
  await toggle();
  await page.locator('[data-flight="true"] .flight-data').waitFor();
  await capture(page, mobile ? "mobile-runway" : "runway");
  await toggle();
  await page.locator('[data-flight="false"]').waitFor();
  await page.locator(".flight-data").waitFor({ state: "hidden" });
  const after = await pose(page);
  assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1]) < 0.2);
  assert.equal(await page.getByTestId("grid-hold").isChecked(), false);
}
try {
  const desktop = await open(false);
  await fly(desktop, false);
  await desktop.keyboard.press("m");
  const board = desktop.locator(".series-panel");
  await board.waitFor();
  assert.equal(await board.locator("[data-event]").count(), 12);
  await capture(desktop, "events");
  await desktop.keyboard.press("Escape");
  await desktop.getByTestId("world").focus();
  await desktop.keyboard.down("w");
  await desktop.waitForFunction(
    () => Number(document.querySelector('[data-testid="speed"]').textContent) > 24,
    null,
    { timeout: 12000 },
  );
  await capture(desktop, "drive");
  await desktop.keyboard.up("w");
  const moving = await pose(desktop);
  console.log(
    city,
    "driving",
    Math.round(moving[7] * 3.6),
    "km/h",
    await desktop.locator(".street").first().textContent(),
  );
  await desktop.keyboard.press("m");
  await board.waitFor();
  await board.locator("[data-event]").first().click();
  await board.locator(".play-event").click();
  await desktop.locator('.timing[data-phase="ready"]').waitFor({ timeout: 10000 });
  await desktop.keyboard.down("w");
  await desktop.waitForTimeout(500);
  assert.equal((await pose(desktop))[7], 0);
  await desktop.locator('.timing[data-phase="racing"]').waitFor({ timeout: 10000 });
  await desktop.waitForFunction(
    () => Number(document.querySelector('[data-testid="speed"]').textContent) > 28,
    null,
    { timeout: 12000 },
  );
  await capture(desktop, "race");
  await desktop.keyboard.up("w");
  assert.equal(await desktop.locator(".standings > div").count(), 4);
  await desktop.getByTestId("restart").click();
  await desktop.locator(".daylight").click();
  await desktop.locator(".time-presets button").last().click();
  await desktop.locator(".daylight").click();
  await desktop.waitForTimeout(850);
  await capture(desktop, "night");
  const storage = await desktop.evaluate(() => Object.keys(localStorage));
  assert.ok(storage.includes(city + "-drive/v1/clock"));
  assert.ok(
    !storage.some(
      (key) => /^(toronto|midtown|beirut|dubai|sf|dhaka)-drive/.test(key) && !key.startsWith(city + "-drive"),
    ),
  );
  await desktop.close();
  const mobile = await open(true);
  await fly(mobile, true);
  await mobile.locator(".atlas").tap();
  await mobile.locator(".series-panel").waitFor();
  await capture(mobile, "mobile-map");
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
