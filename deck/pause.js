import { setPaused } from "./drive-controls.js";
import { menuHref } from "./hosted.js";
import { place } from "./location.js";

const skyline = `<svg class="pause-skyline" aria-hidden="true" viewBox="0 0 216 140" fill="none">
  <defs>
    <linearGradient id="pause-sun" x2="0" y2="1">
      <stop stop-color="#ffdf9d"/><stop offset="1" stop-color="#ff795d"/>
    </linearGradient>
    <pattern id="pause-windows" width="7" height="6" patternUnits="userSpaceOnUse">
      <path stroke="#82b6d9" d="M0 0h3"/>
    </pattern>
  </defs>
  <circle cx="130" cy="87" r="47" fill="url(#pause-sun)"/>
  <path fill="#354968" d="M0 118h31V95h12V83h8V65h11v7h4v38h10V88h14v8h7v-9h24v9h8V76h14v8h7V59h12v30h19V46h11v19h13V54h11v86H0z"/>
  <path fill="#1c314d" d="M0 123h47V90h9v15h19V79h11v21h20V91h14v20h16V83h9V68h16V45h3v-5h8v5h3v57h14V73h15V61h12v79H0z"/>
  <path fill="url(#pause-windows)" d="M76 82h8v20h-8zm72-11h10v35h-10zm16-23h10v56h-10zm28 28h10v38h-10z"/>
  <path fill="#0c192b" d="M0 129h24q8-20 40-20 24 0 35 14l8-60-9-4v-4l9-3 1-8h1l1-21h2l1 21h1l1 8 9 3v4l-9 4 6 53h9V97h12v19h10V99h10v-9h16v25h20V92h18v48H0z"/>
  <path stroke="#fb7464" stroke-width="2" d="M111 24v-8M99 57h24"/>
  <path stroke="#b0caea" d="M108 46h6M106 65l-3 32M26 124q16-20 50-13" opacity=".7"/>
  <path fill="#99c4e7" d="m156 22 4-.5 4-5h1l-1 5 5-.5 2-2-1 4-7 1-3 4h-1l1-4-4-.5z"/>
</svg>`;

export function pauseMenu(world, view, { signal, focus, ready, info, change }) {
  const button = document.createElement("button");
  button.className = "pause-game";
  button.type = "button";
  button.title = "Pause (Esc or Shift+P)";
  button.setAttribute("aria-label", "Pause game");
  // exact dispatches aria-keyshortcuts globally. escape must reach open panels first.
  button.setAttribute("aria-keyshortcuts", "Shift+P");
  button.setAttribute("aria-haspopup", "dialog");
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14m8-14v14" stroke-width="4"/></svg>';
  view.querySelector(".tools").append(button);

  const dialog = document.createElement("dialog");
  dialog.className = "game-pause";
  dialog.setAttribute("aria-labelledby", "pause-heading");
  dialog.innerHTML = `
    <header>
      ${place.key === "toronto-drive" ? skyline : ""}
      <div class="pause-city"></div>
      <h2 id="pause-heading">Paused</h2>
      <p class="pause-location"></p>
    </header>
    <div class="pause-actions">
      <p class="pause-online" hidden>Other drivers keep playing. You’re hidden until you resume.</p>
      <button type="button" class="pause-resume" autofocus>
        <svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 4.5v15l12-7.5z"/></svg>
        Resume <kbd>Esc</kbd>
      </button>
      <button type="button" class="pause-restart">
        <svg viewBox="0 0 24 24"><path d="M4 4v6h6M4 10a8 8 0 1 1 1 7"/></svg>
        <span></span>
      </button>
      <a class="pause-exit" href="${menuHref}">
        <svg viewBox="0 0 24 24"><path d="M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5"/></svg>
        Exit to main menu
      </a>
    </div>`;
  const find = selector => dialog.querySelector(selector);
  const restart = find(".pause-restart");
  find(".pause-city").textContent = place.city;
  // a city may add its own settings below the actions.
  const extra = place.pauseSettings?.(document);
  if (extra) find(".pause-actions").append(extra);
  signal.addEventListener("abort", () => extra?.dispose?.(), { once: true });
  document.body.append(dialog);

  function open() {
    if (!ready() || document.querySelector("dialog[open]")) return;
    const state = info();
    find(".pause-location").textContent = state.location || place.district;
    find(".pause-online").hidden = !state.online;
    restart.hidden = !state.canRestart;
    restart.querySelector("span").textContent = state.flight ? "Reset flight" : "Restart drive";
    world.setAttribute("data-paused", "");
    change(true);
    // exact's blur handler cancels held keys, gamepad input and active touch contacts.
    window.dispatchEvent(new Event("blur"));
    setPaused(true);
    dialog.showModal();
  }
  function resume() {
    if (!dialog.open) return;
    dialog.close();
    setPaused(false);
    world.removeAttribute("data-paused");
    change(false);
    focus();
  }
  button.onclick = open;
  // browsers skip click on a second finger while the driving stick is held.
  button.onpointerdown = event => {
    if (event.pointerType === "touch" && !event.isPrimary) {
      event.preventDefault();
      open();
    }
  };
  find(".pause-resume").onclick = resume;
  restart.onclick = () => {
    const control = info().flight ? "relaunch" : "restart";
    resume();
    world.querySelector('[data-testid="' + control + '"]').click();
  };
  dialog.oncancel = event => {
    event.preventDefault();
    resume();
  };
  // capture shift+p before exact can interpret p as a flight to pearson.
  window.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const shortcut = event.code === "Pause" || (event.shiftKey && event.code === "KeyP");
    if (!shortcut && !(dialog.open && event.key === "Escape")) return;
    if (!dialog.open && !world.contains(event.target) && event.target !== document.body) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) dialog.open ? resume() : open();
  }, { signal, capture: true });
  signal.addEventListener("abort", () => dialog.remove(), { once: true });
  return open;
}
