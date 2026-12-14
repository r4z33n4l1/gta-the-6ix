// two browsers, one city: a local served build plus the local relay (never the
// public site). both guests join online, one drives ahead of the other, and the
// check screenshots the nameplate, the minimap and the atlas markers, the
// join and leave toasts, a "drive with friends" room across the city, and the
// phone layout. screenshots land in artifacts/dhaka/online/.
//
//   bun scene/dhaka/online/check-online.mjs --dist path/to/web-dist
//
// the web-dist comes from CI (`gh run download`): the game is never built here.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { serveOnline } from "./serve-online.mjs";

const repo = resolve(import.meta.dir, "../../..");
const exact = process.env.EXACT || join(repo, ".exact/checkout");
const { chromium } = await import(join(exact, "node_modules/playwright-core/index.mjs"));
const arg = name => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dist = arg("dist");
if (!dist) throw Error("usage: bun scene/dhaka/online/check-online.mjs --dist path/to/web-dist [--out dir]");
const out = resolve(arg("out") || join(repo, "artifacts/dhaka/online"));
await mkdir(out, { recursive: true });
const KEY = "dhaka-drive";
const report = { started: new Date().toISOString(), steps: [], failures: [] };
const step = (name, detail = {}) => {
  console.log("✓", name, Object.keys(detail).length ? JSON.stringify(detail) : "");
  report.steps.push({ name, ...detail });
};

const served = await serveOnline({ dist });
const browser = await chromium.launch({
  headless: true,
  args: [
    process.platform === "darwin" ? "--use-angle=metal" : "--enable-unsafe-swiftshader",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
  ],
});

async function guest(name, { mobile = false } = {}) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1,
  });
  await context.addInitScript(key => {
    try {
      localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour: 15 }));
      localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
    } catch {
      /* screenshots may vary */
    }
  }, KEY);
  // nothing may leave the loopback stand-in for the site.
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
  page.on("console", message => {
    if (message.type() === "error" && !/WebSocket|status of 40[134]/.test(message.text())) {
      report.failures.push(name + ": console error " + message.text());
    }
  });
  await page.goto(served.base + "/");
  await page.locator(".road-view > canvas").first().waitFor({ timeout: 120_000 });
  const close = page.getByLabel("Hide the Open in native link");
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.locator(".road-view .loading").waitFor({ state: "detached", timeout: 180_000 });
  await page.waitForFunction(() => document.querySelector("[data-testid=city-pose]")?.textContent?.includes(","), null, { timeout: 60_000 });
  return { name, page, context };
}

async function goOnline({ page, name }) {
  await page.locator(".dhaka-online-toggle").click();
  await page.locator("#dhaka-online-name").fill(name);
  await page.locator(".dhaka-online-picker .dhaka-online-submit").first().click();
  await page.locator(".dhaka-online[data-connected]").waitFor({ timeout: 30_000 });
  await page.getByTestId("world").focus();
}

// the dock hides while the atlas is open. escape closes it; the close button too.
async function closeAtlas(page) {
  await page.keyboard.press("Escape");
  for (let i = 0; i < 20 && (await page.locator(".atlas").getAttribute("aria-expanded")) === "true"; i++) {
    if (i === 5) await page.getByRole("button", { name: "Close", exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(250);
  }
  assert.equal(await page.locator(".atlas").getAttribute("aria-expanded"), "false", "the atlas should close");
}

const status = page => page.locator(".dhaka-online-status").textContent();
const shot = async (page, file, locator) => {
  const path = join(out, file);
  await (locator ? page.locator(locator).first().screenshot({ path }) : page.screenshot({ path }));
  return path;
};

let failed = null;
// a stuck step must not hold the relay and servers open.
const deadline = setTimeout(() => {
  console.error("FAIL: the check took longer than 10 minutes");
  process.exit(1);
}, 600_000);
try {
  const a = await guest("Gulshan Ghost");
  const b = await guest("রিকশা রানী");
  await goOnline(a);
  step("first guest online", { status: await status(a.page) });
  await goOnline(b);
  step("second guest online", { status: await status(b.page) });

  // the arrival toast and the roster on the first guest's screen.
  await a.page.locator(".dhaka-online-toasts li", { hasText: "রিকশা রানী" }).first().waitFor({ timeout: 20_000 });
  await shot(a.page, "toast-join.png");
  await a.page.waitForFunction(() => /1 nearby/.test(document.querySelector(".dhaka-online-status")?.textContent ?? ""));
  step("join toast and roster", { status: await status(a.page) });

  // the second guest drives ahead, into the first guest's chase camera.
  await b.page.getByTestId("world").focus();
  await b.page.keyboard.down("w");
  await b.page.waitForTimeout(1600);
  await b.page.keyboard.up("w");
  await b.page.waitForTimeout(2500);
  await shot(a.page, "nameplate.png");
  await shot(a.page, "minimap.png", ".atlas");
  const marker = await a.page.evaluate(() => {
    // a marker is drawn in the guest's paint on the corner map canvas.
    const canvas = document.querySelector(".atlas canvas");
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const paints = ["#dc283a", "#2852db", "#ff751e", "#158577", "#f6fbfc", "#ffca28", "#6899c7", "#343b48"]
      .map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
    let hits = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (paints.some(([r, g, bl]) => Math.abs(data[i] - r) < 6 && Math.abs(data[i + 1] - g) < 6 && Math.abs(data[i + 2] - bl) < 6)) hits++;
    }
    return hits;
  });
  assert.ok(marker > 10, "a peer marker in a garage paint should be on the minimap, found " + marker + " pixels");
  step("nameplate and minimap marker", { markerPixels: marker });

  // the atlas shows the same marker with the driver's name.
  await a.page.locator(".atlas").click();
  await a.page.waitForTimeout(1200);
  await shot(a.page, "atlas.png");
  await closeAtlas(a.page);
  step("atlas marker");

  // drive with friends: the first guest starts a room, the second joins by code.
  await a.page.locator(".dhaka-online-toggle").click();
  await a.page.locator(".dhaka-online-friends").click();
  await a.page.locator(".dhaka-online-create").click();
  await a.page.waitForFunction(() => /-/.test(document.querySelector(".dhaka-online-code")?.textContent ?? "") ||
    document.querySelector("#dhaka-friends-error")?.textContent, null, { timeout: 20_000 });
  const code = (await a.page.locator(".dhaka-online-code").textContent()).trim();
  if (!code) throw Error("no room code: " + await a.page.locator("#dhaka-friends-error").textContent());
  assert.match(code, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  await shot(a.page, "friends-dialog.png", ".dhaka-online-friends-dialog");
  await a.page.locator(".dhaka-online-friends-dialog .dhaka-online-submit").click();
  await a.page.locator(".dhaka-online[data-room][data-connected]").waitFor({ timeout: 30_000 });
  await b.page.locator(".dhaka-online-toggle").click();
  await b.page.locator(".dhaka-online-friends").click();
  await b.page.locator("#dhaka-friends-code").fill(code.toLowerCase());
  await b.page.locator(".dhaka-online-friends-dialog .dhaka-online-submit").click();
  await b.page.locator(".dhaka-online[data-room][data-connected]").waitFor({ timeout: 30_000 });
  await a.page.waitForFunction(() => /1 friend/.test(document.querySelector(".dhaka-online-status")?.textContent ?? ""), null, { timeout: 20_000 });
  await a.page.locator(".dhaka-online-toggle").click();
  await shot(a.page, "room-roster.png");
  await a.page.keyboard.press("Escape");
  step("private room", { code: code.slice(0, 4) + "-…", status: await status(a.page) });

  // the second guest leaves: a toast on the first guest's screen.
  await b.page.locator(".dhaka-online-toggle").click();
  await b.page.locator(".dhaka-online-leave").click();
  await a.page.locator(".dhaka-online-toasts li", { hasText: "left" }).first().waitFor({ timeout: 20_000 });
  await shot(a.page, "toast-leave.png");
  step("leave toast");

  // phone layout: the dock, the sheet and the friends dialog fit a 390 px screen.
  const phone = await guest("Phone Rider", { mobile: true });
  await goOnline(phone);
  await shot(phone.page, "phone-dock.png");
  await phone.page.locator(".dhaka-online-toggle").click();
  const sheet = await phone.page.locator(".dhaka-online-sheet").boundingBox();
  assert.ok(sheet && sheet.x >= 0 && sheet.x + sheet.width <= 390, "the sheet fits the phone: " + JSON.stringify(sheet));
  await shot(phone.page, "phone-sheet.png");
  await phone.page.locator(".dhaka-online-friends").click();
  const dialog = await phone.page.locator(".dhaka-online-friends-dialog").boundingBox();
  assert.ok(dialog && dialog.x >= 0 && dialog.x + dialog.width <= 390, "the friends dialog fits: " + JSON.stringify(dialog));
  await shot(phone.page, "phone-friends.png");
  step("phone layout", { sheet, dialog });
} catch (error) {
  failed = error;
  report.failures.push(String(error.stack || error));
} finally {
  await writeFile(join(out, "check-online.json"), JSON.stringify(report, null, 2));
  await browser.close();
  await Promise.race([served.stop(), Bun.sleep(15_000)]);
  clearTimeout(deadline);
}
if (report.failures.length) {
  console.error("FAIL\n" + report.failures.join("\n"));
  process.exit(1);
}
console.log("online check passed; screenshots in " + out);
if (failed) throw failed;
