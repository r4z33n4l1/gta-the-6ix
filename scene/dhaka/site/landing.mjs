// The hosted landing page is the local one (scene/dhaka/landing/index.html) with
// its <!-- hosted:name --> regions swapped for public copy: a real /play/ link,
// the trailer, a controls summary and the full credits. It stays self-contained:
// inline CSS, no scripts, and only same-origin media and fonts.
import { telemetryNotice } from "../deck/telemetry.js";

export const HOSTED_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  "media-src 'self'",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

// Media the page references when a trailer was staged. Paths are site-absolute.
export const MEDIA = {
  trailer: "/media/trailer.mp4",
  loop: "/media/hero-loop.mp4",
  poster: "/media/poster.jpg",
};

export const CONTROLS = [
  ["W A S D or arrow keys", "Drive and steer"],
  ["Space", "Brake"],
  ["E", "Get in or out of the car"],
  ["C", "Change camera"],
  ["M", "Atlas and directions"],
  ["N", "Next time of day"],
  ["V", "Garage"],
  ["Z", "Horn"],
  ["Esc", "Pause"],
];

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function swap(html, name, replacement) {
  const open = `<!-- hosted:${name} -->`;
  const close = `<!-- /hosted:${name} -->`;
  const start = html.indexOf(open);
  const end = html.indexOf(close);
  if (start < 0 || end < start || html.indexOf(open, start + 1) >= 0) {
    throw Error("the landing page needs exactly one hosted:" + name + " region");
  }
  return html.slice(0, start) + replacement + html.slice(end + close.length);
}

function once(html, needle, replacement) {
  const at = html.indexOf(needle);
  if (at < 0 || html.indexOf(needle, at + 1) >= 0) throw Error("expected exactly one " + JSON.stringify(needle));
  return html.slice(0, at) + replacement + html.slice(at + needle.length);
}

const STYLE = `
  /* ---------- hosted edition ---------- */
  @font-face { font-family: "Dhaka Bangla"; font-weight: 600; font-display: swap; src: url("/deck/dhaka-bangla-600.woff2") format("woff2"); }
  @font-face { font-family: "Dhaka Bangla"; font-weight: 700; font-display: swap; src: url("/deck/dhaka-bangla-700.woff2") format("woff2"); }
  :root { --bangla: "Dhaka Bangla", "Kohinoor Bangla", "Bangla Sangam MN", "Noto Sans Bengali", "Nirmala UI", sans-serif; }
  .scene video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  /* the gameplay loop replaces the illustration, which returns for reduced motion. */
  .scene video ~ svg { display: none; }
  .local-note a { color: inherit; }
  .trailer { background: var(--petrol-night); }
  .trailer video { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; margin-top: 36px; border-radius: 22px; background: #02100f; border: 1px solid var(--line); }
  .controls { list-style: none; margin: 40px 0 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .controls li { display: flex; flex-direction: column; gap: 6px; border-radius: 16px; border: 1px solid var(--line); padding: 16px 18px; background: rgba(11, 58, 64, .3); min-width: 0; }
  .controls kbd { font: 600 14px/1.3 var(--mono); color: var(--marigold); }
  .controls span { color: var(--cream-dim); font-size: 15px; }
  .credits.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  footer a { color: var(--cream); }
  @media (max-width: 980px) { .controls { grid-template-columns: repeat(2, minmax(0, 1fr)); } .credits.four { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 620px) { .controls, .credits.four { grid-template-columns: minmax(0, 1fr); } }
  @media (prefers-reduced-motion: reduce) { .scene video { display: none; } .scene video ~ svg { display: block; } }
`;

/** Turn the local landing page into the public one. `trailer` says whether /media/ was staged. */
export function hostedLanding(local, { trailer = true } = {}) {
  let html = local;
  html = once(html, /<meta http-equiv="Content-Security-Policy" content="[^"]*">/.exec(html)?.[0] ?? "<missing csp>",
    `<meta http-equiv="Content-Security-Policy" content="${HOSTED_CSP}">`);
  html = once(html, /<meta name="description" content="[^"]*">/.exec(html)?.[0] ?? "<missing description>",
    '<meta name="description" content="An unofficial fan edition of an open-source city driving game, set in Dhaka. Plays in the browser, no sign-in.">');
  // The hosted page may be indexed; the local preview never is.
  html = once(html, '<meta name="robots" content="noindex, nofollow">\n', "");
  html = once(html, "</style>", STYLE + "</style>");
  if (trailer) {
    html = once(html, '<div class="scene" aria-hidden="true">',
      `<div class="scene" aria-hidden="true">\n    <video src="${MEDIA.loop}" poster="${MEDIA.poster}" autoplay muted loop playsinline preload="metadata" tabindex="-1"></video>`);
  }
  html = swap(html, "status", '<span class="status">Unofficial fan edition · plays in your browser</span>');
  html = swap(html, "actions", `<div class="actions">
      <a class="btn btn-play" href="/play/">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3 L17 10 L5 17 Z" fill="currentColor"/></svg>
        Play now
      </a>
      <a class="btn btn-ghost" href="${trailer ? "#trailer" : "#controls"}">${trailer ? "Watch the trailer" : "See the controls"}</a>
    </div>
    <p class="local-note">Free · no sign-in · best on a desktop browser with a keyboard</p>`);
  const film = trailer ? `<section class="trailer" id="trailer" aria-labelledby="trailer-title">
    <div class="wrap">
      <p class="kicker">Gameplay trailer</p>
      <h2 id="trailer-title">Rush hour, monsoon, dusk<span class="bn" lang="bn">যানজট, বর্ষা, গোধূলি</span></h2>
      <p class="intro">Recorded in the game itself: Gulshan Avenue in evening traffic, a monsoon downpour, the city from the air and Hatirjheel at dusk. No sound.</p>
      <video controls preload="none" playsinline poster="${MEDIA.poster}" src="${MEDIA.trailer}"></video>
    </div>
  </section>

  ` : "";
  const keys = CONTROLS.map(([key, action]) => `<li><kbd>${escape(key)}</kbd><span>${escape(action)}</span></li>`).join("\n        ");
  html = swap(html, "run", `${film}<section class="run" id="controls" aria-labelledby="controls-title">
    <div class="wrap">
      <p class="kicker">How to play</p>
      <h2 id="controls-title">Controls<span class="bn" lang="bn">নিয়ন্ত্রণ</span></h2>
      <p class="intro">The game runs entirely in your browser. It needs WebGL and downloads about 45 MB on first start, so a desktop or a recent phone on a good connection works best. Phones get touch controls. There are no accounts, settings stay in your browser, and the only analytics are an anonymous health report you can turn off (see Privacy below).</p>
      <ul class="controls">
        ${keys}
      </ul>
    </div>
  </section>`);
  html = swap(html, "credits", `<div class="credits four">
    <div>
      <h4>Built on</h4>
      <p>The original open-source city driving game by Rami Maalouf, released under the MIT License. GTA: The Dhaka is an unofficial fan edition of that project.</p>
    </div>
    <div>
      <h4>Map data</h4>
      <p>© OpenStreetMap contributors. Map data is available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener">Open Database License (ODbL) 1.0</a> from <a href="https://www.openstreetmap.org/copyright" rel="noopener">openstreetmap.org/copyright</a>. Street layouts and buildings are artistic reconstructions.</p>
    </div>
    <div>
      <h4>Fonts and media</h4>
      <p>Bangla text uses Noto Sans Bengali under the SIL Open Font License 1.1. Cars and textures are CC0 (Mint, Poly Haven). Illustrations on this page are original. The trailer is recorded from the game. No third-party music.</p>
    </div>
    <div>
      <h4 id="privacy">Privacy<span lang="bn"> · গোপনীয়তা</span></h4>
      <p>No sign-in, ads or tracking. The game saves settings in your browser only. ${escape(telemetryNotice.en)}</p>
      <p lang="bn">${escape(telemetryNotice.bn)}</p>
    </div>
  </div>
  <p class="fine">Unofficial fan project. Not affiliated with, endorsed by or connected to Rockstar Games, Take-Two Interactive, any game publisher, the City of Dhaka, its transport authorities or the brands and places shown. Place names are used for reference only.</p>`);
  return html;
}
