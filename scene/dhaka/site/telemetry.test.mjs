import { describe, expect, test } from "bun:test";
import { MAX_BODY, dataPoint, handleTelemetry, readEvent, sampled } from "./telemetry.js";
import { createWorker } from "./serve.js";
import { loggingDataset } from "./preview.mjs";

const ORIGIN = "https://gta-the-dhaka.example.workers.dev";
const SID = "0123456789abcdef";
const event = (extra = {}) => ({ sid: SID, v: "0.1.0+42", dev: "desktop", mode: "solo", fps: "45-59", q: 1, ...extra });

// a binding that records every data point it is handed.
function dataset() {
  const points = [];
  return { points, writeDataPoint: (point) => points.push(structuredClone(point)) };
}

function post(body, { headers = {}, method = "POST", origin = ORIGIN } = {}) {
  const init = {
    method,
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "CF-Connecting-IP": "203.0.113.9",
      "CF-IPCountry": "BD",
      "User-Agent": "Mozilla/5.0 (secret agent)",
      Cookie: "dhaka_guest=pass-token",
      Referer: ORIGIN + "/play/?room=ABCD-EFGH-JKMN",
      ...headers,
    },
  };
  if (method !== "GET" && method !== "HEAD") init.body = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(ORIGIN + "/api/t", init);
}

describe("field whitelist", () => {
  test("keeps only the known fields, with their values", () => {
    expect(readEvent(event({ ip: "1.2.3.4", name: "Rahim", x: 10, y: 20, ua: "x", room: "ABCD" }))).toEqual({
      sid: SID, v: "0.1.0+42", dev: "desktop", mode: "solo", fps: "45-59", q: 1, players: 0, err: [],
    });
  });

  test("players count only when online", () => {
    expect(readEvent(event({ players: 7 })).players).toBe(0);
    expect(readEvent(event({ mode: "online", players: 7 })).players).toBe(7);
  });

  test("refuses bad values for known fields", () => {
    for (const bad of [
      { sid: "short" }, { sid: "0123456789ABCDEF" }, { sid: 5 }, { dev: "tablet" }, { mode: "co-op" },
      { fps: "61" }, { q: -1 }, { q: 1.5 }, { q: "1" }, { players: -2 }, { v: "<script>" }, { v: "x".repeat(41) },
      { err: "boom" }, { err: ["a", "b", "c", "d"] }, { err: [7] }, { err: ["x".repeat(201)] },
    ]) expect(readEvent(event(bad))).toBeNull();
    for (const bad of [null, [], "text", 4]) expect(readEvent(bad)).toBeNull();
  });

  test("scrubs error texts again on the server", () => {
    const { err } = readEvent(event({ err: ["fetch failed https://x.example/api/room?code=ABCD-EFGH-JKMN at 10.0.0.4 (deck/city.js:9)"] }));
    expect(err).toEqual(["fetch failed /api/room at [ip] (deck/city.js:9)"]);
  });

  test("the data point holds the schema's slots in order", () => {
    expect(dataPoint(readEvent(event({ mode: "online", players: 3, err: ["boom (deck/a.js:1)"] })))).toEqual({
      indexes: [SID],
      blobs: ["0.1.0+42", "desktop", "online", "45-59", "boom (deck/a.js:1)", "", ""],
      doubles: [1, 3],
    });
  });
});

describe("POST /api/t", () => {
  test("writes exactly the whitelisted fields and nothing from the request", async () => {
    const TELEMETRY = dataset();
    const response = await handleTelemetry(post(event({ mode: "online", players: 4, extra: "dropped", err: ["boom (deck/a.js:3)"] })), { TELEMETRY });
    expect(response.status).toBe(204);
    expect(TELEMETRY.points).toEqual([{
      indexes: [SID],
      blobs: ["0.1.0+42", "desktop", "online", "45-59", "boom (deck/a.js:3)", "", ""],
      doubles: [1, 4],
    }]);
    const written = JSON.stringify(TELEMETRY.points);
    for (const secret of ["203.0.113.9", "BD", "Mozilla", "secret agent", "pass-token", "ABCD", "room", "dropped", ORIGIN, "workers.dev"])
      expect(written).not.toContain(secret);
  });

  test("refuses another origin, method, content type or a body of 2 KB", async () => {
    const TELEMETRY = dataset();
    const env = { TELEMETRY };
    expect((await handleTelemetry(post(event(), { origin: "https://evil.example" }), env)).status).toBe(403);
    expect((await handleTelemetry(post(event(), { headers: { Origin: "" } }), env)).status).toBe(403);
    const get = await handleTelemetry(post(null, { method: "GET" }), env);
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    expect((await handleTelemetry(post(event(), { method: "PUT" }), env)).status).toBe(405);
    expect((await handleTelemetry(post(event(), { headers: { "Content-Type": "text/plain" } }), env)).status).toBe(415);
    const big = JSON.stringify(event({ pad: "x".repeat(MAX_BODY) }));
    expect((await handleTelemetry(post(big), env)).status).toBe(413);
    // a lying Content-Length is caught while reading.
    const stream = new Request(ORIGIN + "/api/t", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } }),
      duplex: "half",
    });
    expect((await handleTelemetry(stream, env)).status).toBe(413);
    expect((await handleTelemetry(post("{not json"), env)).status).toBe(400);
    expect((await handleTelemetry(post(event({ dev: "fridge" })), env)).status).toBe(400);
    expect(TELEMETRY.points).toEqual([]);
  });

  test("rate-limits per connection address, which is only the limiter key", async () => {
    const TELEMETRY = dataset();
    const keys = [];
    let calls = 0;
    const TELEMETRY_EVENTS = { limit: async ({ key }) => (keys.push(key), { success: ++calls <= 4 }) };
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await handleTelemetry(post(event()), { TELEMETRY, TELEMETRY_EVENTS })).status);
    expect(statuses).toEqual([204, 204, 204, 204, 429, 429]);
    expect(new Set(keys)).toEqual(new Set(["t:203.0.113.9"]));
    expect(TELEMETRY.points).toHaveLength(4);
    expect(JSON.stringify(TELEMETRY.points)).not.toContain("203.0.113.9");
  });

  test("samples whole sessions by id", async () => {
    expect(sampled("00000000aaaaaaaa", 0.5)).toBe(true);
    expect(sampled("ffffffffaaaaaaaa", 0.5)).toBe(false);
    expect(sampled("ffffffffaaaaaaaa", 1)).toBe(true);
    const TELEMETRY = dataset();
    const kept = await handleTelemetry(post(event({ sid: "00000000aaaaaaaa" })), { TELEMETRY }, { sample: 0.5 });
    const dropped = await handleTelemetry(post(event({ sid: "ffffffffaaaaaaaa" })), { TELEMETRY }, { sample: 0.5 });
    expect([kept.status, dropped.status]).toEqual([204, 204]);
    expect(TELEMETRY.points.map((p) => p.indexes[0])).toEqual(["00000000aaaaaaaa"]);
  });

  test("works without the bindings (local previews)", async () => {
    expect((await handleTelemetry(post(event()), {})).status).toBe(204);
  });

  test("the site Worker answers /api/t before anything else", async () => {
    const TELEMETRY = dataset();
    const worker = createWorker({});
    const assets = { fetch: () => new Response("asset") };
    const response = await worker.fetch(post(event()), { ASSETS: assets, TELEMETRY });
    expect(response.status).toBe(204);
    expect(TELEMETRY.points).toHaveLength(1);
  });

  test("the preview's stand-in binding prints the data point", () => {
    const lines = [];
    loggingDataset((line) => lines.push(line)).writeDataPoint({ indexes: [SID] });
    expect(lines).toEqual([`telemetry {"indexes":["${SID}"]}`]);
  });
});

describe("stats.mjs", async () => {
  const { QUERIES, fpsShares, mergeErrors, onlineShare, peakPerHour } = await import("./stats.mjs");

  test("every report reads only the dataset, within the asked days", () => {
    for (const build of Object.values(QUERIES))
      for (const sql of build(3)) {
        expect(sql).toContain("FROM dhaka_telemetry");
        expect(sql).toContain("INTERVAL '3' DAY");
      }
  });

  test("shapes the rows", () => {
    expect(peakPerHour([
      { bucket: "2026-12-14 10:00:00", sessions: "3" }, { bucket: "2026-12-14 10:35:00", sessions: "9" },
      { bucket: "2026-12-14 11:05:00", sessions: "4" },
    ])).toEqual([{ hour: "2026-12-14 10:00", peak: 9 }, { hour: "2026-12-14 11:00", peak: 4 }]);
    expect(fpsShares([{ dev: "phone", fps: "<15", events: 1 }, { dev: "phone", fps: "60+", events: 3 }]).map((r) => r.share)).toEqual([25, 75]);
    expect(onlineShare([{ mode: "online", sessions: 1, peak_players: 6 }, { mode: "solo", sessions: 3, peak_players: 0 }]))
      .toEqual({ sessions: 4, onlineSessions: 1, onlineShare: 25, peakPlayers: 6 });
    expect(mergeErrors([[{ error: "a", events: 2 }], [{ error: "b", events: 5 }, { error: "a", events: 4 }]]))
      .toEqual([{ error: "a", events: 6 }, { error: "b", events: 5 }]);
  });
});
