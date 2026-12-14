// anonymous session health for the hosted dhaka site: one tiny same-origin
// POST to /api/t when a session starts, then one a minute while the tab is
// visible and the game is not paused, and a last one when the page is hidden.
//
// each event holds only: a random per-tab id kept in memory (never stored), the
// build version, phone or desktop, a frame-rate bucket, the quality step, solo
// or online with the online player count, and up to three error messages with
// their file and line. never an ip, cookie, user agent, position, name, guest id
// or room code: the request is sent without credentials, and errors have their
// query strings and anything shaped like a room code removed.
//
// nothing is sent on loopback, off http(s), with ?telemetry=0, or when the
// browser asks for do not track or global privacy control.
// the worker side is scene/dhaka/site/telemetry.js, which shares the helpers
// here, so this file imports nothing.

// the plain-language disclosure, shown on the hosted landing page and in the
// online panel's privacy note, and repeated in README-sources.md (map-sources.txt).
export const telemetryNotice = {
  en: "The game on the website sends a small anonymous health report when you start and once a minute while " +
    "you play: a random session number that lives only in this tab, the game version, phone or desktop, a " +
    "frame-rate range, the graphics quality step, solo or online with the number of players online, and up to " +
    "three error messages. It never sends your IP address, cookies, browser details, position, name, guest ID " +
    "or room code. Reports are kept for three months, then deleted. To turn it off, add ?telemetry=0 to the " +
    "address, or turn on Do Not Track or Global Privacy Control in your browser. Nothing is sent when the game " +
    "runs on your own computer.",
  bn: "ওয়েবসাইটের গেমটি শুরুতে এবং খেলার সময় প্রতি মিনিটে একটি ছোট বেনামি অবস্থা-রিপোর্ট পাঠায়: শুধু এই " +
    "ট্যাবে থাকা একটি এলোমেলো সেশন নম্বর, গেমের সংস্করণ, ফোন না ডেস্কটপ, ফ্রেম-রেটের একটি সীমা, গ্রাফিক্স " +
    "মানের ধাপ, একা না অনলাইনে (অনলাইনে কতজন খেলোয়াড়), এবং সর্বোচ্চ তিনটি ত্রুটির বার্তা। আপনার আইপি " +
    "ঠিকানা, কুকি, ব্রাউজারের তথ্য, অবস্থান, নাম, গেস্ট আইডি বা রুম কোড কখনো পাঠানো হয় না। রিপোর্ট তিন মাস " +
    "রাখা হয়, তারপর মুছে যায়। বন্ধ করতে ঠিকানার শেষে ?telemetry=0 যোগ করুন, অথবা ব্রাউজারে Do Not Track " +
    "বা Global Privacy Control চালু করুন। নিজের কম্পিউটারে চালালে কিছুই পাঠানো হয় না।",
};

export const ENDPOINT = "/api/t";
export const INTERVAL = 60_000;
export const MAX_ERRORS = 3;
export const MESSAGE_LENGTH = 120;
export const FPS_BUCKETS = ["<15", "15-24", "25-29", "30-44", "45-59", "60+"];

const LOOPBACK = /^(?:localhost|.*\.localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1|\[::\]|0\.0\.0\.0)$/i;
// a frame gap this long is a pause or an idle loop, not a slow frame.
const GAP = 1000;
const MAX_SAMPLES = 4096;

// whole frames per second. the event rounds first: a 60 Hz display measures 59.9.
export function fpsBucket(fps) {
  if (!(fps > 0)) return "";
  if (fps < 15) return "<15";
  if (fps < 25) return "15-24";
  if (fps < 30) return "25-29";
  if (fps < 45) return "30-44";
  if (fps < 60) return "45-59";
  return "60+";
}

export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Strip what could identify a player from an error text: query strings, fragments,
 *  origins, room codes and ip addresses. Shared with the worker, which applies it again. */
export function scrub(text) {
  return String(text ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^/\s'"`)]*/gi, "")
    .replace(/[?#][^\s'"`)]*/g, "")
    .replace(/\b[0-9A-Z]{4}-?[0-9A-Z]{4}-?[0-9A-Z]{4}\b/g, "[code]")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[ip]")
    .trim();
}

/** "message (file:line)", the message cut to 120 characters, the file a bare path. */
export function describeError(message, file, line) {
  const text = scrub(message).slice(0, MESSAGE_LENGTH);
  const path = scrub(file).replace(/^\/+/, "");
  return (path ? `${text} (${path}:${Number(line) || 0})` : text).slice(0, MESSAGE_LENGTH + 80);
}

// the first "url:line:column" frame of a stack, for unhandled rejections.
function stackFrame(stack) {
  const match = /((?:[a-z][a-z0-9+.-]*:\/\/)?[^\s()@]+?):(\d+):\d+/i.exec(String(stack ?? ""));
  return match ? [match[1], match[2]] : ["", 0];
}

/** Whether this page may send anything at all. */
export function telemetryAllowed({ location: where, navigator: nav = {}, window: win = {} } = {}) {
  if (!where || !/^https?:$/.test(where.protocol)) return false;
  if (LOOPBACK.test(where.hostname)) return false;
  if (new URLSearchParams(where.search).get("telemetry") === "0") return false;
  const dnt = nav.doNotTrack ?? win.doNotTrack ?? nav.msDoNotTrack;
  if (dnt === "1" || dnt === "yes") return false;
  if (nav.globalPrivacyControl === true || nav.globalPrivacyControl === "1") return false;
  return true;
}

export function sessionId(random = (bytes) => crypto.getRandomValues(bytes)) {
  return [...random(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The beacon. Everything it touches is passed in so the tests can drive it:
 * `send(body, { final })`, `visible()`, `paused()`, `quality()`, `online()` -> { mode, players },
 * `version` (a string or a promise of one), and `setInterval`/`clearInterval`.
 */
export function createTelemetry({
  send,
  visible = () => true,
  paused = () => false,
  quality = () => 0,
  online = () => ({ mode: "solo", players: 0 }),
  phone = false,
  version = "",
  sid = sessionId(),
  setInterval: every = globalThis.setInterval,
  clearInterval: stop = globalThis.clearInterval,
}) {
  let samples = [],
    errors = [],
    last = 0,
    started = false,
    closed = false,
    pending = Promise.resolve(version).then((v) => (typeof v === "string" ? v : ""), () => "");
  const dev = phone ? "phone" : "desktop";

  function body() {
    const state = online() ?? {};
    const mode = state.mode === "online" ? "online" : "solo";
    const event = { sid, dev, fps: fpsBucket(Math.round(median(samples))), q: Math.max(0, Math.round(quality() || 0)), mode };
    if (mode === "online") event.players = Math.max(0, Math.round(state.players || 0));
    if (errors.length) event.err = errors;
    samples = [];
    errors = [];
    return event;
  }
  // the event is taken now; only the version may still be loading.
  function emit(final = false) {
    const event = body();
    return pending.then((v) => {
      if (closed && !final) return;
      send(JSON.stringify({ ...event, v }), { final });
    });
  }

  const timer = every(() => {
    // hidden or paused: send nothing, and start the next minute fresh.
    if (!visible() || paused()) {
      samples = [];
      return;
    }
    started = true;
    emit();
  }, INTERVAL);

  return {
    sid,
    /** The session starts: one event, as soon as the tab is visible. Call again when it shows. */
    start() {
      if (started || closed || !visible()) return;
      started = true;
      emit();
    },
    /** One rendered frame, at its requestAnimationFrame timestamp. */
    frame(time) {
      const interval = last ? time - last : 0;
      last = time;
      if (interval > 0 && interval < GAP && samples.length < MAX_SAMPLES) samples.push(1000 / interval);
    },
    error(text) {
      if (errors.length < MAX_ERRORS && text && !errors.includes(text)) errors.push(text);
    },
    /** The page is being hidden: flush what this minute collected, once. */
    hide() {
      last = 0;
      if (closed || !started || (!samples.length && !errors.length)) return;
      emit(true);
    },
    close() {
      closed = true;
      stop(timer);
    },
  };
}

// context comes from city.js: view, signal, phone (mobile.js, the phone layout),
// quality() and paused().
export function mountTelemetry({ view, signal, phone, quality, paused } = {}) {
  if (typeof window === "undefined" || !telemetryAllowed({ location, navigator, window })) return null;
  const version = fetch(new URL("../app.version.json", import.meta.url), { credentials: "omit" })
    .then((response) => (response.ok ? response.json() : {}))
    .then(({ version = "", buildNumber = "" } = {}) => String(version) + (buildNumber ? "+" + buildNumber : ""))
    .catch(() => "");
  const post = (body, { final } = {}) =>
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      // no cookies: the guest pass is never sent with an event. keepalive lets the
      // last event of a closing tab finish, as sendBeacon would, without credentials.
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      keepalive: Boolean(final),
    }).catch(() => {});
  const telemetry = createTelemetry({
    send: post,
    version,
    phone: Boolean(phone),
    visible: () => document.visibilityState === "visible",
    paused: () => Boolean(paused?.()),
    quality: () => quality?.() ?? 0,
    online() {
      const dock = view?.querySelector?.(".dhaka-online");
      return dock?.dataset.state === "online"
        ? { mode: "online", players: Number(dock.dataset.players) || 0 }
        : { mode: "solo", players: 0 };
    },
  });
  const options = { signal, capture: true };
  window.addEventListener("error", (event) => {
    // resource load failures reach a capturing listener too; only script errors count.
    if (!(event instanceof ErrorEvent)) return;
    telemetry.error(describeError(event.message, event.filename && new URL(event.filename, location.href).pathname, event.lineno));
  }, options);
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const [file, line] = stackFrame(reason?.stack);
    const path = file ? (() => { try { return new URL(file, location.href).pathname; } catch { return file; } })() : "";
    telemetry.error(describeError(reason?.message ?? String(reason), path, line));
  }, options);
  // a tab opened in the background starts its session when first shown.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") telemetry.hide();
    else telemetry.start();
  }, { signal });
  window.addEventListener("pagehide", () => telemetry.hide(), { signal });
  signal?.addEventListener("abort", () => telemetry.close(), { once: true });
  telemetry.start();
  return telemetry;
}
