// the session-health beacon (deck/telemetry.js): cadence, opt-outs and what an event holds.
import { afterEach, describe, expect, test } from "bun:test";
import {
  INTERVAL, createTelemetry, describeError, fpsBucket, mountTelemetry, scrub, sessionId, telemetryAllowed,
} from "./deck/telemetry.js";

const at = (url) => new URL(url);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// a manual interval and a recording sender.
function harness(options = {}) {
  const sent = [];
  let tick = null;
  const state = { visible: true, paused: false, quality: 0, online: { mode: "solo", players: 0 } };
  const telemetry = createTelemetry({
    send: (body, meta) => sent.push({ ...JSON.parse(body), final: meta.final }),
    visible: () => state.visible,
    paused: () => state.paused,
    quality: () => state.quality,
    online: () => state.online,
    version: "0.1.0+7",
    sid: "00112233aabbccdd",
    setInterval: (fn, ms) => ((tick = { fn, ms }), 1),
    clearInterval: () => (tick = null),
    ...options,
  });
  // n frames at the given rate.
  let clock = 1000;
  const frames = (fps, n = 60) => {
    for (let i = 0; i < n; i++) telemetry.frame((clock += 1000 / fps));
  };
  return { sent, state, telemetry, frames, minute: async () => (tick?.fn(), flush()), get tick() { return tick; } };
}

describe("opt-outs", () => {
  const ok = { location: at("https://gta-the-dhaka.example.workers.dev/play/"), navigator: {}, window: {} };

  test("the hosted site may send", () => {
    expect(telemetryAllowed(ok)).toBe(true);
  });

  test("loopback hosts never send", () => {
    for (const url of ["http://localhost:8815/", "http://127.0.0.1:8817/play/", "http://127.4.5.6/", "http://[::1]:8817/",
      "http://0.0.0.0:8000/", "http://game.localhost/"])
      expect(telemetryAllowed({ ...ok, location: at(url) })).toBe(false);
  });

  test("?telemetry=0, Do Not Track and Global Privacy Control turn it off", () => {
    expect(telemetryAllowed({ ...ok, location: at("https://gta-the-dhaka.example.workers.dev/play/?telemetry=0") })).toBe(false);
    expect(telemetryAllowed({ ...ok, location: at("https://gta-the-dhaka.example.workers.dev/play/?telemetry=1") })).toBe(true);
    expect(telemetryAllowed({ ...ok, navigator: { doNotTrack: "1" } })).toBe(false);
    expect(telemetryAllowed({ ...ok, window: { doNotTrack: "1" } })).toBe(false);
    expect(telemetryAllowed({ ...ok, navigator: { doNotTrack: "0" } })).toBe(true);
    expect(telemetryAllowed({ ...ok, navigator: { globalPrivacyControl: true } })).toBe(false);
  });

  test("files and native hosts never send", () => {
    expect(telemetryAllowed({ ...ok, location: at("file:///Users/x/index.html") })).toBe(false);
    expect(telemetryAllowed({})).toBe(false);
  });
});

describe("mount on loopback", () => {
  const saved = {};
  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) globalThis[key] = value;
  });

  test("sends nothing and installs nothing", async () => {
    let requests = 0;
    for (const key of ["window", "location", "navigator", "fetch", "document"]) saved[key] = globalThis[key];
    globalThis.window = { addEventListener: () => requests++ };
    globalThis.location = at("http://127.0.0.1:8817/play/");
    globalThis.fetch = async () => (requests++, new Response(null, { status: 204 }));
    globalThis.document = { visibilityState: "visible", addEventListener: () => requests++ };
    expect(mountTelemetry({ phone: false })).toBeNull();
    await flush();
    expect(requests).toBe(0);
  });
});

describe("cadence", () => {
  test("one event at the start, then one a minute", async () => {
    const h = harness();
    expect(h.tick.ms).toBe(INTERVAL);
    h.telemetry.start();
    h.telemetry.start();
    await flush();
    expect(h.sent).toEqual([{ sid: "00112233aabbccdd", dev: "desktop", fps: "", q: 0, mode: "solo", v: "0.1.0+7", final: false }]);
    h.frames(60);
    await h.minute();
    h.frames(28);
    h.state.quality = 2;
    await h.minute();
    expect(h.sent.map((e) => [e.fps, e.q])).toEqual([["", 0], ["60+", 0], ["25-29", 2]]);
  });

  test("nothing while hidden or paused, and a hidden minute starts fresh", async () => {
    const h = harness();
    h.telemetry.start();
    await flush();
    h.frames(20);
    h.state.visible = false;
    await h.minute();
    h.state.visible = true;
    h.state.paused = true;
    await h.minute();
    expect(h.sent).toHaveLength(1);
    h.state.paused = false;
    h.frames(50);
    await h.minute();
    expect(h.sent.map((e) => e.fps)).toEqual(["", "45-59"]);
  });

  test("a tab opened hidden starts when it is first shown", async () => {
    const h = harness();
    h.state.visible = false;
    h.telemetry.start();
    await flush();
    expect(h.sent).toHaveLength(0);
    h.state.visible = true;
    h.telemetry.start();
    await flush();
    expect(h.sent).toHaveLength(1);
  });

  test("page hide flushes the minute once, marked final", async () => {
    const h = harness();
    h.telemetry.start();
    await flush();
    h.telemetry.hide();
    await flush();
    expect(h.sent).toHaveLength(1); // nothing new to say
    h.frames(35);
    h.telemetry.hide();
    h.telemetry.hide(); // visibilitychange and pagehide both fire
    await flush();
    expect(h.sent.slice(1)).toEqual([expect.objectContaining({ fps: "30-44", final: true })]);
  });

  test("closing stops the minute timer", async () => {
    const h = harness();
    h.telemetry.start();
    h.telemetry.close();
    expect(h.tick).toBeNull();
  });

  test("the median of the minute picks the bucket", () => {
    const h = harness();
    h.frames(60, 100);
    h.frames(10, 20); // a short hitch does not move the median
    h.telemetry.start();
    return flush().then(() => expect(h.sent[0].fps).toBe("60+"));
  });

  test("online mode carries the player count; solo carries none", async () => {
    const h = harness({ phone: true });
    h.state.online = { mode: "online", players: 5 };
    h.telemetry.start();
    await flush();
    h.state.online = { mode: "solo", players: 0 };
    h.frames(60);
    await h.minute();
    expect(h.sent.map(({ dev, mode, players }) => ({ dev, mode, players }))).toEqual([
      { dev: "phone", mode: "online", players: 5 },
      { dev: "phone", mode: "solo", players: undefined },
    ]);
  });

  test("up to three distinct errors per event, then they reset", async () => {
    const h = harness();
    for (const e of ["a (deck/x.js:1)", "a (deck/x.js:1)", "b", "c", "d"]) h.telemetry.error(e);
    h.telemetry.start();
    await flush();
    h.frames(60);
    await h.minute();
    expect(h.sent.map((e) => e.err)).toEqual([["a (deck/x.js:1)", "b", "c"], undefined]);
  });

  test("an event holds only the documented fields", async () => {
    const h = harness();
    h.state.online = { mode: "online", players: 2, name: "Rahim", room: "ABCD-EFGH-JKMN", x: 1 };
    h.telemetry.error("boom");
    h.telemetry.start();
    await flush();
    const { final, ...event } = h.sent[0];
    expect(Object.keys(event).sort()).toEqual(["dev", "err", "fps", "mode", "players", "q", "sid", "v"]);
  });
});

describe("helpers", () => {
  test("fps buckets", () => {
    expect([0, 10, 15, 24.9, 25, 29, 30, 44, 45, 59.9, 60, 144].map(fpsBucket)).toEqual(
      ["", "<15", "15-24", "15-24", "25-29", "25-29", "30-44", "30-44", "45-59", "45-59", "60+", "60+"]);
  });

  test("session ids are 16 random hex digits", () => {
    expect(sessionId()).toMatch(/^[0-9a-f]{16}$/);
    expect(sessionId()).not.toBe(sessionId());
    expect(sessionId((b) => b.fill(255))).toBe("ffffffffffffffff");
  });

  test("errors lose urls' hosts and queries, room codes and addresses, and are cut to 120 characters", () => {
    expect(scrub("GET https://gta.example/drive?room=ABCD-EFGH-JKMN#x failed")).toBe("GET /drive failed");
    expect(scrub("room ABCDEFGHJKMN from 192.168.1.20")).toBe("room [code] from [ip]");
    expect(describeError("x".repeat(300), "/deck/city.js", 224)).toBe("x".repeat(120) + " (deck/city.js:224)");
    expect(describeError("boom", "", 0)).toBe("boom");
  });
});

describe("disclosure", async () => {
  const { telemetryNotice } = await import("./deck/telemetry.js");
  const { hostedLanding } = await import("./site/landing.mjs");
  const local = await Bun.file(new URL("./landing/index.html", import.meta.url)).text();
  const sources = await Bun.file(new URL("./README-sources.md", import.meta.url)).text();

  test("says what is sent, what never is, the retention and the opt-outs, in English and Bangla", () => {
    for (const phrase of ["random session number", "version", "phone or desktop", "frame-rate", "quality", "players online",
      "three error messages", "IP address", "cookies", "position", "name", "guest ID", "room code", "three months",
      "?telemetry=0", "Do Not Track", "Global Privacy Control"]) expect(telemetryNotice.en).toContain(phrase);
    for (const phrase of ["তিন মাস", "?telemetry=0", "Do Not Track", "Global Privacy Control", "আইপি"]) expect(telemetryNotice.bn).toContain(phrase);
  });

  test("appears on the hosted landing page and in the credits text", () => {
    const page = hostedLanding(local, { trailer: false });
    const escape = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    expect(page).toContain(escape(telemetryNotice.en));
    expect(page).toContain(`<p lang="bn">${escape(telemetryNotice.bn)}</p>`);
    expect(page).not.toMatch(/no analytics/i);
    expect(sources).toContain("## Privacy");
    expect(sources).toContain("`?telemetry=0`");
    expect(sources).toContain("রিপোর্ট তিন মাস রাখা হয়");
  });
});
