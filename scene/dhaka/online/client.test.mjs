// the browser half: graceful failure without a relay, the privacy notice, and
// that the deck modules resolve in the flat staged deck (scene/dhaka/deck over deck/).
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { privacyNotice, requestPass, unavailable } from "../deck/dhaka-guest.js";

const repo = resolve(import.meta.dir, "../../..");
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("the local static build, a closed port and a broken worker all read as unavailable", async () => {
  const site = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: req =>
    req.method === "POST" ? new Response("Method Not Allowed", { status: 405 }) : new Response("<html>", { status: 404 }) });
  globalThis.location = new URL(`http://127.0.0.1:${site.port}/play/`);
  expect(await requestPass("Gulshan Ghost")).toEqual({ error: unavailable });
  const port = site.port;
  await site.stop(true);
  globalThis.location = new URL(`http://127.0.0.1:${port}/play/`);
  expect(await requestPass("Gulshan Ghost")).toEqual({ error: unavailable });
  expect(await requestPass("x", async () => json(503, { error: "offline" }))).toEqual({ error: unavailable });
  expect(await requestPass("x", async () => new Response("<h1>oops", { status: 200 }))).toEqual({ error: unavailable });
});

test("the worker's answers map to the picker's messages", async () => {
  globalThis.location = new URL("https://dhaka.example/play/");
  let seen;
  const ok = await requestPass("Banani Bolt", async (url, init) => {
    seen = { url: String(url), init };
    return json(200, { name: "Banani Bolt" });
  });
  expect(ok).toEqual({ name: "Banani Bolt" });
  expect(seen.url).toBe("https://dhaka.example/api/guest");
  expect(seen.init.method).toBe("POST");
  expect(JSON.parse(seen.init.body)).toEqual({ name: "Banani Bolt" });
  expect(await requestPass("x", async () => json(400, { error: "blocked" }))).toEqual({ error: "blocked" });
  expect(await requestPass("x", async () => json(400, { error: "weird" }))).toEqual({ error: unavailable });
  expect(await requestPass("x", async () => json(429, { error: "rate" }))).toEqual({ error: "rate" });
});

test("the privacy notice names everything that is sent and how long it is kept", () => {
  const text = privacyNotice.en.join(" ");
  for (const phrase of ["guest name", "random ID", "cookie", "car", "paint", "live position", "paused", "transit",
    "flying", "in memory only", "anonymous health report", "never who", "email", "IP address", "Forget me"]) {
    expect(text).toContain(phrase);
  }
  expect(privacyNotice.bn).toContain("মেমোরিতে");
});

test("online deck modules resolve against the staged deck and carry no upstream branding", () => {
  const ours = join(repo, "scene/dhaka/deck"), shared = join(repo, "deck");
  for (const file of ["dhaka-online.js", "dhaka-online-rate.js", "dhaka-online-motion.js", "dhaka-guest.js", "dhaka-names.js", "dhaka-online.css"]) {
    const text = readFileSync(join(ours, file), "utf8");
    expect(/6ix/i.test(text), file).toBe(false);
    if (!file.endsWith(".js")) continue;
    for (const [, names, path] of text.matchAll(/import\s+(\{[^}]*\}|\*\s+as\s+\w+)\s+from\s+"\.\/([^"]+)"/g)) {
      const source = existsSync(join(ours, path)) ? join(ours, path) : join(shared, path);
      expect(existsSync(source), file + " -> " + path).toBe(true);
      if (!names.startsWith("{")) continue;
      const exported = readFileSync(source, "utf8");
      for (const name of names.slice(1, -1).split(",").map(n => n.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
        expect(new RegExp(`export\\s+(async\\s+)?(function|const|let|class)\\s+${name}\\b`).test(exported), path + " exports " + name).toBe(true);
      }
    }
  }
  const location = readFileSync(join(repo, "scene/dhaka/location.js"), "utf8");
  expect(location).toContain('import("./dhaka-online.js")');
  const city = readFileSync(join(shared, "city.js"), "utf8");
  expect(city).toMatch(/else if \(place\.online\)/);
  // riders and map markers reach the session through two small hooks.
  expect(city).toMatch(/online\?\.\(flight \|\| transit\.active[^;]*riding\)/);
  expect(city).toContain("peers: online.peers()");
  expect(readFileSync(join(shared, "navigation.js"), "utf8")).toContain("nav.peers");
});
