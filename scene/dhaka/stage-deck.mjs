// stage the shared deck with dhaka's deck files over it, as the city build
// does, in a temporary folder the tests can import from.
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// canvas textures need a document. a drawing context that accepts every call
// is enough for the plates and pavement maps that traffic.js makes.
const context = new Proxy({}, { get: (_, key) => (key === "createRadialGradient" || key === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };

export function stageDeck(name, location) {
  const deck = join(import.meta.dir, "../../deck");
  const stage = mkdtempSync(join(tmpdir(), "dhaka-" + name + "-"));
  for (const file of readdirSync(deck))
    if (/\.(js|json)$/.test(file) && file !== "location.js") cpSync(join(deck, file), join(stage, file));
  cpSync(join(import.meta.dir, "../editions/world/activity-profile.js"), join(stage, "activity-profile.js"));
  for (const file of readdirSync(join(import.meta.dir, "deck")))
    if (file.endsWith(".js")) cpSync(join(import.meta.dir, "deck", file), join(stage, file));
  writeFileSync(join(stage, "location.js"), location);
  return { dir: stage, path: (file) => join(stage, file), dispose: () => rmSync(stage, { recursive: true, force: true }) };
}

// a dhaka place with the given deck modules wired in, for tests that need it.
export const testPlace = (extra = "") => `import { createFleet } from "./fleet.js";
export const place = { title: "Dhaka test", city: "Dhaka", plate: "DHAKA", prefixes: ["DH"], key: "dhaka-drive",
  latitude: 23.81, longitude: 90.41, timeZone: "Asia/Dhaka", taxis: false, surveys: false, leftHandTraffic: true, createFleet };
${extra}`;
