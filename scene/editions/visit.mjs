// exercise the actual deck and exact state through each modal, including
// returning to the original street after a rooftop visit.
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import { join } from "node:path";
import assert from "node:assert/strict";
const city = process.argv[2];
const [port, pin] = {
  dhaka: [8815, "Dhanmondi"],
  beirut: [8785, "Tripoli"],
  dubai: [8795, "Marina"],
  sf: [8805, "Berkeley"],
  nyc: [8775, "JFK"],
}[city];
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
});
const page = await browser.newPage({ viewport: { width: 1340, height: 816 } });
const errors = [];
page.on("pageerror", (e) => {
  console.error(e.stack);
  errors.push(e.message);
});
page.on("console", (m) => {
  if (m.type() === "error") {
    console.error(m.text());
    errors.push(m.text());
  }
});
page.on("response", (r) => {
  if (r.status() >= 400) errors.push(r.url());
});
const pose = async () => (await page.getByTestId("city-pose").textContent()).split(",").map(Number);
const room = (name) =>
  page.waitForFunction((name) => document.querySelector('[data-testid="room"]')?.textContent === name, name);
async function shot(name) {
  await page.waitForTimeout(550);
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, city + "-" + name + ".jpg"), quality: 90 });
  console.log(city, name, (await pose()).slice(0, 3));
}
const tap = (key) => page.keyboard.press(key);
page.setDefaultTimeout(18000);
try {
  await page.goto("http://127.0.0.1:" + port + "/");
  await page.locator(".journey-open").waitFor({ timeout: 60000 });
  await page.locator(".loading").waitFor({ state: "hidden", timeout: 60000 });
  await page.getByTestId("world").focus();
  const origin = await pose();
  await shot("new-street");
  await tap("j");
  await room("garage");
  await shot("parking");
  await tap("e");
  await page.locator(".place-go").filter({ hasText: "Lobby" }).waitFor();
  await tap("j");
  await room("lobby");
  await shot("lobby");
  await tap("j");
  await room("roof");
  await shot("roof");
  assert.equal(await page.locator(".metro-near").isVisible(), false);
  assert.equal(await page.locator(".journey-dock").isVisible(), false);
  await tap("Escape");
  await room("");
  assert.deepEqual((await pose()).slice(0, 3), origin.slice(0, 3));
  await tap("o");
  const pick = page.getByLabel("Destination", { exact: true });
  const value = await pick
    .locator("option")
    .evaluateAll((o, pin) => o.find((k) => k.textContent.includes(pin))?.value, pin);
  assert.ok(value != null);
  await pick.selectOption(value);
  await page.locator('[data-do="route"]').click();
  await page.waitForFunction(
    () => document.querySelector(".journey-guide")?.textContent.includes("km"),
    null,
    { timeout: 50000 },
  );
  await shot("route");
  await page.locator(".journey-guide").click();
  await page.locator('[data-do="trial"]').click();
  await page.waitForFunction(() => document.querySelector(".journey-guide")?.textContent.includes("Ready"));
  await page.keyboard.down("w");
  try {
    await page.waitForFunction(() =>
      /0:0[0-9]\.[1-9]/.test(document.querySelector(".journey-guide")?.textContent),
    );
  } finally {
    await page.keyboard.up("w");
  }
  await shot("trial");
  await page.locator(".journey-stop").click();
  await page.getByTestId("world").focus();
  await tap("b");
  const option = page.locator(".metro-list button").first();
  await option.waitFor();
  if ((await option.textContent()).includes("Go to stop")) await option.click();
  await shot("departures");
  await option.click();
  await page.locator(".metro-list button").filter({ hasText: "Ride" }).first().click();
  await shot("arrival");
  assert.equal((await pose())[6], 1);
  if (city === "nyc") {
    // exercise a complete run from the initial camera through west 44th street.
    await page.reload();
    await page.locator(".journey-open").waitFor({ timeout: 60000 });
    await page.locator(".loading").waitFor({ state: "hidden", timeout: 60000 });
    await page.locator(".journey-open").click();
    await page.locator('[data-do="here"]').click();
    const steps = 5;
    for (let i = 0; i < steps; i++) await page.locator('[data-do="in"]').click();
    const map = page.locator(".journey-map canvas");
    const [width, height] = await map.evaluate((canvas) => [canvas.clientWidth, canvas.clientHeight]);
    const [x, z] = await pose();
    const {
      imageBounds: [north, east, south, west],
    } = await page.evaluate(() => fetch("./deck/region-profile.json").then((r) => r.json()));
    const fit = Math.min((width - 20) / (west - east), (height - 20) / (south - north));
    const zoom = Math.min(3, Math.max(fit, 0.075) * 1.8 ** steps);
    await map.click({ position: { x: width / 2 + (z - 43.2) * zoom, y: height / 2 + (61.9 - x) * zoom } });
    assert.equal(await page.locator('.journey [data-do="drive"]').innerText(), "Teleport");
    assert.equal(await page.locator(".journey-info strong").innerText(), "7th Avenue");
    await page.locator('[data-do="trial"]').click();
    const guide = page.locator(".journey-guide");
    await guide.filter({ hasText: "Ready" }).waitFor();
    await page.getByTestId("world").focus();
    await page.keyboard.down("w");
    try {
      await guide.filter({ hasText: "Finish" }).waitFor({ timeout: 24000 });
    } finally {
      await page.keyboard.up("w");
    }
    await shot("time-finish");
    assert.match(await guide.innerText(), /New personal best/);
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("trial/v1")));
    assert.equal(keys.length, 1);
    assert.match(keys[0], /^midtown-drive\//);
  }
  assert.deepEqual(errors, []);
} catch (e) {
  await shot("visit-error");
  console.error(await page.locator(".loading").allTextContents());
  throw e;
} finally {
  await browser.close();
}
