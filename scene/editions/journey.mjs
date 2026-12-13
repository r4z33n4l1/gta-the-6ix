// run against the packaged editions. use real buttons, keyboard and touch.
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import { join } from "node:path";
import assert from "node:assert/strict";

const [city, mode = "tour"] = process.argv.slice(2);
const [port, code, destination] = {
  dubai: [8795, "DXB", "Marina"],
  dhaka: [8815, "DAC", "Dhanmondi"],
  beirut: [8785, "BEY", "Cedars"],
  sf: [8805, "SFO", "Berkeley"],
  nyc: [8775, "JFK", "Brooklyn"],
}[city];
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
});
const mobile = mode === "phone";
const page = await browser.newPage({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1320, height: 780 },
  hasTouch: mobile,
  isMobile: mobile,
});
const errors = [];
page.setDefaultTimeout(15000);
const test = (name) => page.getByTestId(name);
const read = async (name) => (await test(name).textContent()).split(",").map(Number);
async function controlsClear(a, b) {
  const [u, v] = await Promise.all([a.boundingBox(), b.boundingBox()]);
  if (!u || !v) return;
  assert.ok(
    u.x + u.width <= v.x || v.x + v.width <= u.x || u.y + u.height <= v.y || v.y + v.height <= u.y,
    "overlapping controls: " + a + " and " + b,
  );
}
async function shot(name) {
  await page.waitForTimeout(700);
  if (process.env.SHOTS)
    await page.screenshot({
      path: join(process.env.SHOTS, city + "-" + (mobile ? "touch-" : "") + name + ".jpg"),
      quality: 91,
    });
  console.log(name, await read("city-pose"), await read("flight"));
}
const button = (selector) => (mobile ? page.locator(selector).tap() : page.locator(selector).click());
async function choose(name) {
  await button(".journey-open");
  const select = page.locator(".journey-pick select");
  const value = await select
    .locator("option")
    .evaluateAll((opts, text) => opts.find((o) => o.textContent.includes(text))?.value, name);
  assert.ok(value != null, "missing destination " + name);
  await select.selectOption(value);
}
async function state(n) {
  await page.waitForFunction(
    (n) => Number(document.querySelector('[data-testid="flight"]').textContent.split(",")[9]) === n,
    n,
    { timeout: 95000 },
  );
}
const action = (op) => button('.journey [data-do="' + op + '"]');
page.on("pageerror", (e) => {
  console.log("error", e.stack);
  errors.push(e.message);
});
page.on("console", (m) => {
  if (m.type() === "error") {
    console.log(m.text().slice(0, 650));
    errors.push(m.text().slice(0, 150));
  }
});
page.on("response", (r) => {
  if (r.status() >= 400) errors.push(r.url());
});
try {
  await page.goto("http://127.0.0.1:" + port + "/");
  await page.waitForFunction(
    () =>
      document.querySelector(".loading button") ||
      (!document.querySelector(".loading") && document.querySelector(".journey-open")),
    null,
    { timeout: 70000 },
  );
  await test("world").focus();
  await shot("street");
  await controlsClear(page.locator(".journey-open"), page.locator(".atlas"));
  assert.deepEqual(errors, []);
  if (mode === "smoke") await page.keyboard.press("f");
  else {
    await choose(code);
    await shot("atlas");
    if (code === "BEY") {
      assert.equal(await page.getByLabel("Runway", { exact: true }).inputValue(), "auto");
      await action("approach");
      await state(2);
      assert.ok(Math.sin((await read("flight"))[3]) > 0.99);
      await shot("approach");
      const [x, altitude, z] = await read("flight");
      assert.ok(x < -3000 && z > 1800 && altitude > 485, "runway 17 should start offshore");
      assert.match(await page.locator(".flight-message").innerText(), /Corniche ahead/);
      await button('[data-testid="relaunch"]');
      await state(0);
      assert.ok(Math.sin((await read("flight"))[3]) < -0.8);
      await choose(code);
    }
    await action("drive");
    await page.locator(".boarding").waitFor();
    await shot("terminal");
    await button(".boarding");
    await page.locator(".boarding").filter({ hasText: "Board aircraft" }).waitFor();
    await shot("gate");
    assert.equal((await read("city-pose"))[6], 1);
    await button(".boarding");
    await page.locator(".boarding").filter({ hasText: "Line up" }).waitFor();
    await shot("taxi");
    await button(".boarding");
  }
  await state(0);
  await shot("runway");
  await controlsClear(page.locator(".journey-open"), page.locator(".atlas"));
  assert.equal(await test("world").getAttribute("data-airport"), code);
  if (code === "BEY") assert.ok(Math.sin((await read("flight"))[3]) < -0.8);
  if (mode === "full") {
    await test("world").focus();
    await page.keyboard.down("w");
    await state(2);
    await page.waitForTimeout(3700);
    await page.keyboard.up("w");
    await shot("departure");
    await page.keyboard.press("c");
    await shot("cockpit");
    await page.keyboard.press("l");
    if (code === "BEY") {
      await page.locator(".flight-message").filter({ hasText: "Corniche ahead" }).waitFor();
      await page.keyboard.press("6");
      await page
        .locator(".flight-message")
        .filter({ hasText: "Final approach · 17" })
        .waitFor({ timeout: 45000 });
      await shot("final");
    }
    await page.keyboard.down("Space");
    await state(4);
    await page.waitForFunction(
      () => Number(document.querySelector('[data-testid="flight"]').textContent.split(",")[6]) < 1,
      null,
      { timeout: 50000 },
    );
    await page.keyboard.up("Space");
    await shot("landing");
    if (code === "BEY") assert.ok(Math.sin((await read("flight"))[3]) > 0.99);
    await page.keyboard.press("f");
    await page.waitForFunction(() => document.querySelector('[data-testid="flight"]').textContent === "");
    assert.equal((await read("city-pose"))[6], 1);
    await page.keyboard.press("e");
    await shot("return");
    assert.equal((await read("city-pose"))[6], 0);
  }
  await choose(destination);
  await action("cruise");
  await state(2);
  await shot("flyover");
  await controlsClear(page.locator(".journey-open"), page.locator(".atlas"));
  await controlsClear(page.locator(".flight-bearing"), page.locator(".connect-pad"));
  await choose(destination);
  await action("drive");
  await shot("district");
  await controlsClear(page.locator(".journey-open"), page.locator(".atlas"));
  await controlsClear(page.locator(".metro-near"), test("dashboard"));
  assert.equal(await test("flight").textContent(), "");
  await test("world").focus();
  await page.keyboard.down("w");
  await page.waitForTimeout(1650);
  await page.keyboard.up("w");
  await shot("rolling");
  assert.ok((await read("city-pose"))[7] > 0.2);
  await page.keyboard.press("b");
  await shot("rail");
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(errors, await page.locator(".loading").allTextContents());
  await shot("issue");
  throw e;
} finally {
  await browser.close();
}
