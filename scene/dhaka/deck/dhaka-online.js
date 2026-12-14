// opt-in online play for the dhaka edition. nothing here touches the network
// until the player presses "play online" and picks a guest driver name.
// the relay, motion smoothing, name tags and crowd rendering are adapted from
// the upstream project's hosting/online.js (MIT, see software-license.txt).
// the server half lives in scene/dhaka/online/.

import * as T from "./three.js";
import { createVehicle } from "./vehicle.js";
import { createPeople } from "./pedestrians.js";
import { surfaceHeight } from "./spatial.js";
import { canvasMap } from "./surfaces.js";
import { trafficPaint } from "./traffic.js";
import { mobile } from "./mobile.js";
import { checkName, nameMax, nameProblems } from "./dhaka-names.js";
import {
  backoff, checkRoom, createRoom, forgetPass, linkedRoom, onlineSupported, privacyNotice, relayStatus, remembered,
  requestPass, roomCode, roomLink, soloReasons, unavailable,
} from "./dhaka-guest.js";
import { jumped, keepalive, keepaliveMs, sendInterval, wirePose } from "./dhaka-online-rate.js";
import { Arrivals, Motion } from "./dhaka-online-motion.js";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const viewLimit = mobile ? 12 : 31;
const detailLimit = mobile ? 5 : 10;
const tagFont = 'bold 47px "Dhaka Bangla", system-ui, sans-serif';
const bnDigits = n => String(n).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d]);
const escape = text => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const bi = (en, bn) => `<span>${escape(en)}</span> <span class="dhaka-online-bn" lang="bn">${escape(bn)}</span>`;
// the relay accepts these player vehicles. a peer whose kind this build cannot
// draw (before dhaka/gameplay's models land) falls back to the sedan.
const models = new Set(["sedan", "trail", "cng", "rickshaw"]);
const travels = {
  boat: ["on the water taxi", "জলট্যাক্সিতে", "⛴"],
  metro: ["on the MRT", "মেট্রোরেলে", "🚇"],
  bus: ["on a bus", "বাসে", "🚌"],
  // a passenger in a hired cng or pedal rickshaw (dhaka/gameplay's hail.js).
  cng: ["in a CNG", "সিএনজিতে", "🛺"],
  rickshaw: ["on a rickshaw", "রিকশায়", "🛺"],
};

// ---- interface ------------------------------------------------------------

function dock(view, signal, actions) {
  const root = document.createElement("div");
  root.className = "dhaka-online";
  root.innerHTML = `
    <button type="button" class="dhaka-online-toggle" aria-controls="dhaka-online-sheet" aria-expanded="false">
      <i aria-hidden="true"></i><span class="dhaka-online-status"></span>
    </button>
    <section id="dhaka-online-sheet" class="dhaka-online-sheet" aria-label="Drivers nearby" hidden>
      <strong></strong>
      <p class="dhaka-online-room" hidden></p>
      <ul></ul>
      <nav>
        <button type="button" class="dhaka-online-friends">${bi("Drive with friends", "বন্ধুদের সাথে চালান")}</button>
        <button type="button" class="dhaka-online-rename">${bi("Change name", "নাম বদলান")}</button>
        <button type="button" class="dhaka-online-leave">${bi("Play solo", "একা খেলুন")}</button>
      </nav>
    </section>
    <ol class="dhaka-online-toasts" role="status" aria-live="polite"></ol>`;
  const find = s => root.querySelector(s);
  const button = find(".dhaka-online-toggle"), message = find(".dhaka-online-status");
  const sheet = find("section"), list = find("ul"), heading = find("strong"), roomLine = find(".dhaka-online-room");
  const toasts = find(".dhaka-online-toasts");
  let online = false;
  const toggle = open => {
    sheet.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  button.onclick = () => (online ? toggle(sheet.hidden) : actions.join());
  for (const [selector, action] of [[".dhaka-online-friends", "friends"], [".dhaka-online-rename", "rename"], [".dhaka-online-leave", "leave"]]) {
    find(selector).onclick = () => {
      toggle(false);
      actions[action]();
    };
  }
  // keep taps on the dock from steering or orbiting the camera.
  root.addEventListener("pointerdown", e => e.stopPropagation());
  window.addEventListener("pointerdown", e => {
    if (!sheet.hidden && !root.contains(e.target)) toggle(false);
  }, { signal, capture: true });
  window.addEventListener("keydown", e => {
    if (e.key === "Escape" && !sheet.hidden) {
      toggle(false);
      button.focus();
      e.stopPropagation();
    }
  }, { signal, capture: true });
  view.append(root);

  const rows = new Map();
  let total = 0, room = null;
  function say(en, bn) {
    const html = bi(en, bn);
    if (message.innerHTML !== html) message.innerHTML = html;
  }
  function population(value = total) {
    total = value;
    const count = Math.max(total, rows.size);
    const html = room ? bi("Friends' room", "বন্ধুদের রুম")
      : total ? bi("Dhaka · " + count + " online", "ঢাকা · " + bnDigits(count) + " অনলাইনে") : bi("Dhaka", "ঢাকা");
    if (heading.innerHTML !== html) heading.innerHTML = html;
  }
  function clear() {
    list.replaceChildren();
    rows.clear();
    root.removeAttribute("data-connected");
    population(0);
  }
  function offline(en = "Play online", bn = "অনলাইনে খেলুন") {
    online = false;
    toggle(false);
    clear();
    root.dataset.state = "offline";
    button.setAttribute("aria-haspopup", "dialog");
    say(en, bn);
  }
  // a short notice under the dock, for arrivals and departures.
  function toast(en, bn) {
    const item = document.createElement("li");
    item.innerHTML = bi(en, bn);
    toasts.append(item);
    while (toasts.children.length > 3) toasts.firstElementChild.remove();
    setTimeout(() => item.remove(), 4500);
  }
  offline();
  return {
    offline,
    toast,
    status(en, bn) {
      online = true;
      root.dataset.state = "online";
      button.removeAttribute("aria-haspopup");
      clear();
      say(en, bn);
    },
    room(code) {
      room = code;
      roomLine.hidden = !code;
      if (code) roomLine.innerHTML = bi("Room " + code, "রুম");
      root.toggleAttribute("data-room", Boolean(code));
      population();
    },
    population,
    roster(players, me) {
      root.toggleAttribute("data-connected", true);
      const nearby = Math.max(0, players.length - 1);
      if (room) say(nearby + (nearby === 1 ? " friend" : " friends"), "বন্ধু " + bnDigits(nearby));
      else say(nearby + " nearby", "কাছাকাছি " + bnDigits(nearby));
      // preserve the scroll position and current rows as drivers change order.
      const active = new Set(players.map(p => p.id));
      for (const [id, row] of rows) {
        if (active.has(id)) continue;
        row.remove();
        rows.delete(id);
      }
      for (const player of players) {
        let row = rows.get(player.id);
        if (!row) {
          row = document.createElement("li");
          rows.set(player.id, row);
          if (player.id === me) list.prepend(row);
          else list.append(row);
        }
        // names are text, never markup.
        const name = player.name + (player.id === me ? " (you · আপনি)" : player.away ? " (away · দূরে)" : "");
        if (row.textContent !== name) row.textContent = name;
        row.toggleAttribute("data-away", Boolean(player.away));
        if (row.style.getPropertyValue("--paint") !== player.color) row.style.setProperty("--paint", player.color);
      }
      population();
    },
    remove() {
      root.remove();
    },
  };
}

// a modal on the page body, like the pause menu, so typing a name never drives the car.
function picker(signal) {
  const dialog = document.createElement("dialog");
  dialog.className = "dhaka-online-picker";
  dialog.setAttribute("aria-labelledby", "dhaka-online-title");
  dialog.innerHTML = `
    <form method="dialog" novalidate>
      <h2 id="dhaka-online-title">${bi("Play online", "অনলাইনে খেলুন")}</h2>
      <p class="dhaka-online-lede">${bi("Drive Dhaka with other players. No account or email.",
        "অন্যদের সাথে ঢাকায় চালান। কোনো অ্যাকাউন্ট বা ইমেইল লাগবে না।")}</p>
      <label for="dhaka-online-name">${bi("Driver name", "চালকের নাম")}</label>
      <input id="dhaka-online-name" name="name" type="text" autocomplete="nickname" spellcheck="false"
        maxlength="${nameMax * 2}" aria-describedby="dhaka-online-hint dhaka-online-error" required>
      <p id="dhaka-online-hint" class="dhaka-online-hint">${bi(
        `3–${nameMax} letters or numbers. Bangla works too. Other drivers will see it.`,
        `৩–${bnDigits(nameMax)} অক্ষর। বাংলাও চলবে। অন্যরা নামটি দেখবে।`)}</p>
      <p id="dhaka-online-error" class="dhaka-online-error" role="alert"></p>
      <details class="dhaka-online-privacy">
        <summary>${bi("What is shared?", "কী শেয়ার হয়?")}</summary>
        ${privacyNotice.en.map(p => `<p>${escape(p)}</p>`).join("")}
        <p lang="bn" class="dhaka-online-bn">${escape(privacyNotice.bn)}</p>
        <button type="button" class="dhaka-online-forget">${bi("Forget me", "আমাকে মুছুন")}</button>
      </details>
      <div class="dhaka-online-actions">
        <button type="button" value="cancel" class="dhaka-online-cancel">${bi("Cancel", "বাতিল")}</button>
        <button type="submit" value="join" class="dhaka-online-submit">${bi("Drive online", "অনলাইনে চালান")}</button>
      </div>
    </form>`;
  const find = s => dialog.querySelector(s);
  const form = find("form"), input = find("input"), error = find(".dhaka-online-error"), submit = find(".dhaka-online-submit");
  // stop the game's window shortcuts (hud, phone panel) from reading the typed name.
  for (const type of ["keydown", "keyup", "keypress"]) dialog.addEventListener(type, e => e.stopPropagation());
  document.body.append(dialog);
  signal.addEventListener("abort", () => dialog.remove(), { once: true });

  let resolve = null;
  const finish = value => {
    const done = resolve;
    resolve = null;
    if (dialog.open) dialog.close();
    done?.(value);
  };
  const show = (reason) => {
    const [en, bn] = reason === unavailable
      ? ["Online play isn't available on this build. Solo driving still works.", "এখানে অনলাইন খেলা নেই। একা চালানো যাবে।"]
      : reason === "rate" ? ["Too many tries. Wait a minute and try again.", "অনেকবার চেষ্টা হয়েছে। এক মিনিট পরে আবার চেষ্টা করুন।"]
      : nameProblems[reason] ?? nameProblems.type;
    error.innerHTML = bi(en, bn);
  };
  input.oninput = () => { error.textContent = ""; };
  find(".dhaka-online-cancel").onclick = () => finish(null);
  dialog.oncancel = e => {
    e.preventDefault();
    finish(null);
  };
  find(".dhaka-online-forget").onclick = async () => {
    remembered.clear();
    input.value = "";
    await forgetPass();
    error.innerHTML = bi("Forgotten. Nothing about you is kept.", "মুছে ফেলা হয়েছে।");
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const checked = checkName(input.value);
    if (!checked.ok) return show(checked.reason);
    submit.disabled = true;
    const result = await requestPass(checked.name);
    submit.disabled = false;
    if (result.error) return show(result.error);
    remembered.set(result.name);
    finish(result.name);
  };
  return {
    // resolves to the accepted name, or null when the player cancels.
    ask(current = remembered.get()) {
      if (document.querySelector("dialog[open]")) return Promise.resolve(null);
      input.value = current;
      error.textContent = "";
      // exact's blur handler releases held keys, like the pause menu.
      window.dispatchEvent(new Event("blur"));
      dialog.showModal();
      input.focus();
      input.select();
      return new Promise(done => { resolve = done; });
    },
    error: show,
  };
}


// "drive with friends": start a private room and share its code or link, join
// one by code, or go back to the open city. resolves to { room } (a code, or
// null for the open city) or null when the player cancels.
function friends(signal) {
  const dialog = document.createElement("dialog");
  dialog.className = "dhaka-online-picker dhaka-online-friends-dialog";
  dialog.setAttribute("aria-labelledby", "dhaka-friends-title");
  dialog.innerHTML = `
    <form method="dialog" novalidate>
      <h2 id="dhaka-friends-title">${bi("Drive with friends", "বন্ধুদের সাথে চালান")}</h2>
      <p class="dhaka-online-lede">${bi("A private room: friends see each other anywhere in the city. Codes last 24 hours.",
        "একটি প্রাইভেট রুম: শহরের যেকোনো জায়গায় বন্ধুরা একে অপরকে দেখবে। কোড ২৪ ঘণ্টা চলে।")}</p>
      <div class="dhaka-online-share" hidden>
        <output class="dhaka-online-code" aria-label="Room code"></output>
        <button type="button" class="dhaka-online-copy">${bi("Copy invite link", "লিংক কপি করুন")}</button>
      </div>
      <button type="button" class="dhaka-online-create">${bi("Start a room", "রুম খুলুন")}</button>
      <label for="dhaka-friends-code">${bi("Or enter a friend's code", "অথবা বন্ধুর কোড লিখুন")}</label>
      <input id="dhaka-friends-code" type="text" inputmode="text" autocomplete="off" autocapitalize="characters"
        spellcheck="false" maxlength="16" placeholder="XXXX-XXXX-XXXX" aria-describedby="dhaka-friends-error">
      <p id="dhaka-friends-error" class="dhaka-online-error" role="alert"></p>
      <div class="dhaka-online-actions">
        <button type="button" class="dhaka-online-public">${bi("Open city", "খোলা শহর")}</button>
        <button type="submit" class="dhaka-online-submit">${bi("Join room", "রুমে যোগ দিন")}</button>
      </div>
    </form>`;
  const find = s => dialog.querySelector(s);
  const input = find("input"), error = find(".dhaka-online-error"), share = find(".dhaka-online-share");
  const output = find(".dhaka-online-code"), create = find(".dhaka-online-create");
  for (const type of ["keydown", "keyup", "keypress"]) dialog.addEventListener(type, e => e.stopPropagation());
  document.body.append(dialog);
  signal.addEventListener("abort", () => dialog.remove(), { once: true });
  let resolve = null;
  const finish = value => {
    const done = resolve;
    resolve = null;
    if (dialog.open) dialog.close();
    done?.(value);
  };
  const show = (en, bn) => { error.innerHTML = bi(en, bn); };
  function shareCode(code) {
    share.hidden = false;
    output.textContent = code;
    input.value = code;
  }
  input.oninput = () => { error.textContent = ""; };
  dialog.oncancel = e => {
    e.preventDefault();
    finish(null);
  };
  find(".dhaka-online-public").onclick = () => finish({ room: null });
  create.onclick = async () => {
    create.disabled = true;
    const made = await createRoom();
    create.disabled = false;
    if (made.error === "rate") return show("Too many rooms. Wait a minute.", "অনেক রুম। এক মিনিট অপেক্ষা করুন।");
    if (made.error) return show("Couldn't start a room. Solo driving still works.", "রুম খোলা গেল না।");
    shareCode(made.code);
  };
  find(".dhaka-online-copy").onclick = async () => {
    const link = roomLink(output.textContent);
    try {
      if (navigator.share && mobile) await navigator.share({ title: "GTA: The Dhaka", text: "Drive Dhaka with me", url: link });
      else await navigator.clipboard.writeText(link);
      show("Invite link copied. Send it to your friends.", "লিংক কপি হয়েছে।");
    } catch {
      // a refused clipboard still leaves the code on screen to read out.
      show("Share this code: " + output.textContent, "এই কোডটি দিন: " + output.textContent);
    }
  };
  find("form").onsubmit = async e => {
    e.preventDefault();
    const code = roomCode(input.value);
    if (!code) return show("Enter a 12-character room code.", "১২ অক্ষরের রুম কোড লিখুন।");
    const live = await checkRoom(code);
    if (live === "expired") return show(...soloReasons.expired);
    if (live !== "ok") return show(...soloReasons.offline);
    finish({ room: code });
  };
  return {
    ask(current) {
      if (document.querySelector("dialog[open]")) return Promise.resolve(null);
      error.textContent = "";
      share.hidden = !current;
      if (current) shareCode(current);
      else input.value = "";
      window.dispatchEvent(new Event("blur"));
      dialog.showModal();
      (current ? find(".dhaka-online-copy") : create).focus();
      return new Promise(done => { resolve = done; });
    },
  };
}

// ---- relay connection -----------------------------------------------------

// keep the relay session separate from the simulation. during a renewal,
// wait for a new welcome before retiring the previous connection, so peers
// never blink. a lost connection retries with jittered backoff; a relay that
// is full, out of its daily quota or unreachable ends in solo play with a
// bilingual reason. a hidden tab withdraws the car, then hangs up after 15 s
// and reconnects when the tab returns.
function connect(signal, receive, status, room) {
  const url = new URL("/drive", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  if (room) url.searchParams.set("room", room);
  let active, pending, lastReply = 0, lastOut = 0, timeout, retry, refresh, hiding, failures = 0;
  let suspended = false, stopped = false, welcomed = false, probing = false;
  function send(packet) {
    if (active?.readyState !== WebSocket.OPEN || active.bufferedAmount > 16384) return false;
    active.send(typeof packet === "string" ? packet : JSON.stringify(packet));
    lastOut = performance.now();
    return true;
  }
  function stop() {
    clearTimeout(refresh);
    clearTimeout(timeout);
    clearTimeout(retry);
    const sockets = [active, pending];
    active = pending = null;
    for (const ws of sockets) ws?.close();
  }
  function end(reason) {
    stopped = true;
    stop();
    status(...reason, true);
  }
  // after a failed connection, ask the worker why before trying again.
  async function diagnose() {
    if (probing) return;
    probing = true;
    const [relay, code] = await Promise.all([relayStatus(), room ? checkRoom(room) : "ok"]);
    probing = false;
    if (stopped || signal.aborted) return;
    if (code === "expired") end(soloReasons.expired);
    else if (relay === "quota" || relay === "full") end(soloReasons[relay]);
    else if (relay === "offline" && failures >= 6) end(soloReasons.offline);
  }
  function open() {
    if (pending || suspended || stopped || signal.aborted) return;
    let ws;
    try {
      ws = pending = new WebSocket(url);
    } catch {
      pending = null;
      // report after the session has finished starting.
      setTimeout(() => end(soloReasons.offline));
      return;
    }
    timeout = setTimeout(() => ws.close(), 10000);
    ws.onmessage = ({ data }) => {
      if (ws !== pending && ws !== active) return;
      lastReply = performance.now();
      if (data === "pong") return;
      let packet;
      try {
        packet = JSON.parse(data);
      } catch {
        return;
      }
      // the relay can revoke a seat before the browser finishes closing tcp.
      if (packet.type === "closed") {
        disconnected(packet);
        ws.close();
        return;
      }
      if (ws === pending) {
        if (packet.type !== "welcome") return;
        clearTimeout(timeout);
        clearTimeout(refresh);
        const old = active;
        active = ws;
        pending = null;
        old?.close();
        failures = 0;
        welcomed = true;
        refresh = setTimeout(open, (8.5 + Math.random()) * 60 * 1000);
      }
      receive(packet, lastReply);
    };
    ws.onclose = disconnected;
    function disconnected({ code }) {
      if (ws !== active && ws !== pending) return;
      if (ws === active) {
        active = null;
        clearTimeout(refresh);
        // a renewal in flight takes over without a visible gap.
        if (pending) return;
      } else {
        pending = null;
        clearTimeout(timeout);
      }
      const final = {
        4001: ["Left online play", "অনলাইন ছেড়েছেন"],
        4002: ["Playing in another tab", "অন্য ট্যাবে খেলছেন"],
        4004: soloReasons.implausible,
        1008: soloReasons.offline,
      }[code];
      if (final) return end(final);
      if (suspended || stopped) return;
      if (!active) status("Reconnecting", "আবার সংযোগ হচ্ছে");
      failures++;
      // a first join that never got a welcome, or a run of failures: ask why.
      if (!welcomed || failures % 3 === 0) diagnose();
      clearTimeout(retry);
      retry = setTimeout(open, backoff(failures - 1));
    }
  }
  // the relay ends a seat after 25 s without a message and a parked car sends
  // nothing, so a quiet socket sends the keepalive text, which the runtime
  // answers itself, for free. a relay silent for 22 s is replaced: the socket
  // closes and the retry reconnects.
  const heartbeat = setInterval(() => {
    if (!active) return;
    const now = performance.now();
    if (now - lastReply > 2.2 * keepaliveMs) active.close();
    else if (now - lastOut > keepaliveMs || now - lastReply > keepaliveMs) send(keepalive);
  }, 2000);
  function suspend() {
    suspended = true;
    stop();
    status("Paused while away", "দূরে থাকায় বিরতি");
  }
  function resume() {
    if (!suspended || stopped) return;
    suspended = false;
    failures = 0;
    status("Reconnecting", "আবার সংযোগ হচ্ছে");
    open();
  }
  document.addEventListener("visibilitychange", () => {
    clearTimeout(hiding);
    if (document.hidden) {
      // the game stops drawing in a hidden tab; withdraw the car at once.
      send({ type: "away" });
      hiding = setTimeout(suspend, 15_000);
    } else resume();
  }, { signal });
  window.addEventListener("pagehide", () => { suspended = true; stop(); }, { signal });
  window.addEventListener("pageshow", e => {
    if (e.persisted) resume();
  }, { signal });
  signal.addEventListener("abort", () => { clearInterval(heartbeat); clearTimeout(hiding); stop(); }, { once: true });
  open();
  return {
    send,
    close() {
      stopped = true;
      send({ type: "leave" });
      clearInterval(heartbeat);
      clearTimeout(hiding);
      stop();
    },
  };
}

// ---- rendering ------------------------------------------------------------

// bind one reusable name tag texture to each car. depth testing lets buildings
// hide names, and the tag follows the driver when they get out.
function nameplate(scene) {
  const map = canvasMap(384, 96, () => {});
  map.flipY = true;
  const mat = new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  const tag = new T.Mesh(new T.PlaneGeometry(1, 0.25), mat);
  tag.visible = false;
  scene.add(tag);
  let shown;
  function draw({ name, color, label }) {
    const ctx = map.image.getContext("2d");
    ctx.clearRect(0, 0, 384, 96);
    ctx.fillStyle = "#04191deb";
    ctx.beginPath();
    ctx.roundRect(0, 0, 384, 90, 45);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(43, 45, 14, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = "#f7eed888";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#f7eed8";
    ctx.font = tagFont;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label || name, 212, 46, 278);
    map.needsUpdate = true;
  }
  function paint(player) {
    shown = player;
    draw(player);
    // bangla glyphs come from the bundled face. redraw once it has loaded.
    if (/[ঀ-৿]/.test(player.name) && document.fonts?.load) {
      document.fonts.load(tagFont, player.name).then(() => { if (shown === player) draw(player); }, () => {});
    }
  }
  return { tag, paint };
}

// use the city's traffic shells for overflow, in two draws regardless of
// crowd size. keep each car's own paint and its ground position.
function distantCars(scene, cars, ground) {
  const transform = new T.Object3D(), tint = new T.Color();
  const fleet = cars.slice(0, 2).map((car, i) => {
    const mesh = new T.InstancedMesh(car.geometry, trafficPaint(car, i === 1, true), viewLimit);
    mesh.name = "online-traffic";
    mesh.visible = mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  });
  return (visible) => {
    for (const mesh of fleet) mesh.count = 0;
    for (let i = detailLimit; i < visible.length; i++) {
      const { pose, color } = visible[i];
      // the shells are the two cars. a distant cng or rickshaw waits for a detail slot.
      if (pose.vehicle !== "sedan" && pose.vehicle !== "trail") continue;
      const suv = pose.vehicle === "trail";
      const mesh = fleet[Number(suv)] ?? fleet[0];
      if (!mesh) continue;
      const scale = suv ? 2.16 : 2.39;
      const y = pose.roadY || ground(pose.carX, pose.carZ);
      transform.position.set(pose.carX, y + 0.016 - mesh.geometry.boundingBox.min.y * scale, pose.carZ);
      transform.rotation.set(-(pose.roadPitch || 0), Math.PI - pose.carHeading, 0, "YXZ");
      transform.scale.setScalar(scale);
      transform.updateMatrix();
      mesh.setMatrixAt(mesh.count, transform.matrix);
      mesh.setColorAt(mesh.count++, tint.set(pose.paint || color));
    }
    for (const mesh of fleet) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  };
}


const round1 = v => Math.round(v * 10) / 10;

// one online session: a relay socket plus the peers it draws. returns the
// per-frame function the city calls with the local pose (null while hidden)
// and what the player rides, if anything.
function session({ scene, camera, renderer, cars, gt, view, signal, schedule, suggestPaint }, display, ended, room) {
  const peers = new Map(), vehicles = [], plates = [], walkers = [], visible = [];
  const labels = [], placed = [], markers = [];
  const point = new T.Vector3();
  const ground = surfaceHeight(scene);
  const arrivals = new Arrivals();
  let people, distant, me, sent, lastSent = -Infinity, previous = 0;
  let nearest = Infinity, company = 0, lastFrame = null, lastFrameAt = 0, jump = false, rode = null;

  function release(peer) {
    if (!peer.vehicle) return;
    peer.vehicle.root.visible = false;
    peer.vehicle.reset();
    vehicles.push(peer.vehicle);
    peer.vehicle = null;
  }
  function remove(peer) {
    release(peer);
    if (peer.plate) {
      peer.plate.tag.visible = false;
      plates.push(peer.plate);
    }
    peers.delete(peer.id);
  }
  function clearPeers() {
    for (const peer of peers.values()) remove(peer);
    distant?.([]);
    walkers.length = 0;
    people?.update(null, 0);
    arrivals.reset();
  }
  function status(en, bn, final) {
    clearPeers();
    me = null;
    if (final) ended(en, bn);
    else display.status(en, bn);
    schedule();
  }
  // a riding peer's tag says what they ride.
  function tagFor(peer) {
    const ride = travels[peer.pose?.travel];
    return ride ? ride[2] + " " + peer.name : peer.name;
  }
  function notify(players) {
    for (const { kind, player } of arrivals.update(players, performance.now())) {
      if (kind === "join") {
        if (room) display.toast(player.name + " joined the room", player.name + " রুমে এলেন");
        else display.toast(player.name + " is nearby", player.name + " কাছে এসেছেন");
      } else if (room) display.toast(player.name + " left the room", player.name + " রুম ছেড়েছেন");
      else display.toast(player.name + " drove off", player.name + " চলে গেছেন");
    }
  }
  function packet(m, now) {
    if (m.type === "population") {
      display.population(m.total);
      return;
    }
    if (m.type === "welcome" || m.type === "state") {
      if (m.type === "welcome") {
        // a renewal keeps the seat, so peers stay on screen without a blink.
        if (me !== m.me) for (const peer of peers.values()) remove(peer);
        me = m.me;
        sent = undefined;
        if (m.nearby === true) relay.send({ type: "view", limit: viewLimit });
        suggestPaint?.(m.players.find(player => player.id === me)?.color);
      }
      const active = new Set(m.players.map(p => p.id));
      for (const peer of peers.values()) if (!active.has(peer.id)) remove(peer);
      for (const player of m.players) {
        if (player.id === me) continue;
        const current = peers.get(player.id);
        if (current) {
          current.away = Boolean(player.away);
          if (current.name === player.name && current.color === player.color) continue;
          current.name = player.name;
          current.color = player.color;
          current.tag = null;
          current.actor.paint.set(player.color);
          continue;
        }
        peers.set(player.id, { ...player, away: Boolean(player.away), motion: new Motion(), actor: {
          style: parseInt(player.color.slice(1), 16), gait: 0, scale: 1, look: 0,
          paint: new T.Color(player.color),
        } });
      }
      if (m.type === "state") notify(m.players.filter(p => p.id !== me));
      display.roster(m.players, me);
    }
    if (m.poses) {
      for (const pose of m.poses) peers.get(pose.id)?.motion.push(pose, now);
    } else if (m.type === "pose") {
      peers.get(m.id)?.motion.push(m, now);
    } else if (m.type !== "state" && m.type !== "welcome") return;
    schedule();
  }
  display.status("Connecting", "সংযোগ হচ্ছে");
  display.room(room);
  const relay = connect(signal, packet, status, room);

  function publish(local, now, riding) {
    if (!me) return;
    if (!local) {
      const at = riding?.at;
      if (travels[riding?.kind] && at && Number.isFinite(at.x) && Number.isFinite(at.z)) {
        // a rider: a coarse position on the boat, train or bus, once a second.
        rode = riding.kind;
        if (now - lastSent < 1000) return;
        const pose = { travel: riding.kind, x: round1(at.x), z: round1(at.z), heading: 0 };
        const key = JSON.stringify(pose);
        if (key !== sent && relay.send({ type: "pose", pose })) {
          sent = key;
          lastSent = now;
        }
        return;
      }
      // paused, flying or in a replay: withdraw the street position.
      if (sent !== null && relay.send({ type: "away" })) sent = null;
      return;
    }
    // a restart, the garage or the end of a ride moves the car further than it
    // could drive. tell the relay first, so it excuses the jump.
    if (lastFrame && jumped(lastFrame, local, (now - lastFrameAt) / 1000)) jump = true;
    lastFrame = { x: local.x, z: local.z, carX: local.carX, carZ: local.carZ };
    lastFrameAt = now;
    if (now - lastSent < sendInterval({ peers: company, nearest, speed: local.speed }) && !jump) return;
    // share the visible car only. credits, unlocks and other saved paints stay local.
    const pose = wirePose({ ...local, vehicle: models.has(local.vehicle) ? local.vehicle : "sedan" });
    const key = JSON.stringify(pose);
    if (key === sent) return;
    if (jump || rode) {
      relay.send({ type: "travel", reason: rode ?? "restart" });
      jump = false;
      rode = null;
    }
    if (relay.send({ type: "pose", pose })) {
      sent = key;
      lastSent = now;
    }
  }

  function frame(local, now, riding) {
    publish(local, now, riding);
    const dt = clamp((now - previous) / 1000, 0, 0.08);
    previous = now;
    visible.length = walkers.length = labels.length = placed.length = markers.length = 0;
    let active = false;
    nearest = Infinity;
    company = 0;
    const eye = local ?? (riding?.at && { x: riding.at.x, z: riding.at.z, carX: riding.at.x, carZ: riding.at.z, carHeading: 0 });
    const width = Math.max(1, view.clientWidth);
    const height = Math.max(1, view.clientHeight);
    const labelWidth = clamp(width * 0.22, 82, 108);
    const lens = camera.projectionMatrix.elements[0];
    const vertical = camera.projectionMatrix.elements[5];
    const marginX = Math.hypot(lens, 1) * 3.6;
    const marginY = Math.hypot(vertical, 1) * 3.6;
    camera.updateMatrixWorld();
    const sin = Math.sin(local?.carHeading || 0), cos = Math.cos(local?.carHeading || 0);
    for (const peer of peers.values()) {
      peer.detail = false;
      if (peer.plate) peer.plate.tag.visible = false;
      const latest = peer.motion.latest;
      if (peer.away || !latest) continue;
      company++;
      if (now - peer.motion.frames.at(-1).received < peer.motion.delay + 100) active = true;
      // every peer goes on the map; room friends at any distance.
      markers.push({ x: latest.x, z: latest.z, color: latest.paint || peer.color, name: peer.name,
        friend: Boolean(room), faded: Boolean(latest.travel) });
      const pose = eye && peer.motion.sample(now);
      if (!pose) continue;
      const dist = Math.hypot(pose.x - eye.x, pose.z - eye.z);
      const carDist = pose.travel ? Infinity : Math.hypot(pose.carX - eye.x, pose.carZ - eye.z);
      nearest = Math.min(nearest, dist, carDist);
      if (Math.min(dist, carDist) > 240) continue;
      peer.pose = pose;
      const riderTag = tagFor(peer);
      if (peer.tag !== riderTag && peer.plate) peer.plate.paint({ name: peer.name, color: peer.color, label: riderTag });
      peer.tag = riderTag;
      // a restart can put several drivers on the same start point. keep the
      // local car and chase camera clear until their paths separate.
      const dx = pose.carX - eye.carX, dz = pose.carZ - eye.carZ;
      const overlap = local && Math.abs(dx * cos + dz * sin) < 1.9 && Math.abs(dx * sin - dz * cos) < 4.5;
      const duplicate = visible.some(p => (p.pose.carX - pose.carX) ** 2 + (p.pose.carZ - pose.carZ) ** 2 < 1.8 ** 2);
      const behind = Math.hypot(camera.position.x - pose.carX, camera.position.z - pose.carZ) < 3.2;
      point.set(pose.carX, (pose.roadY || 0) + 0.8, pose.carZ).applyMatrix4(camera.matrixWorldInverse);
      if (!pose.travel && !overlap && !duplicate && !behind && carDist < 240 && point.z < 3.6 &&
          Math.abs(point.x * lens) < marginX - point.z && Math.abs(point.y * vertical) < marginY - point.z) {
        peer.carDist = carDist;
        peer.priority = carDist - (peer.vehicle ? 4 : 0);
        visible.push(peer);
      }
      const y = dist < 115 ? (pose.roadY || ground(pose.x, pose.z)) : 0;
      if (pose.walking && dist < 100 && dist > 0.55) {
        const p = peer.actor;
        const speed = Math.abs(pose.speed);
        p.gait += dt * speed * 4;
        Object.assign(p, { x: pose.x, y, z: pose.z, yaw: Math.PI - pose.heading,
          walking: Math.min(1, speed / 1.6), moving: speed > 0.1 });
        walkers.push(p);
      }
      // a rider's tag floats higher, above the boat's canopy or the bus roof.
      const lift = pose.travel ? 4.2 : 2.55;
      if (dist < 115 && (pose.walking || pose.travel || (!duplicate && !behind && !overlap))) {
        point.set(pose.x, y + lift, pose.z).applyMatrix4(camera.matrixWorldInverse);
        if (point.z < -1 && Math.abs(point.x * lens) < -point.z * (1 - labelWidth / width) &&
            Math.abs(point.y * vertical) < -point.z) {
          peer.distance = dist;
          peer.labelHeight = y + lift;
          peer.screenX = -point.x * lens * width / (2 * point.z);
          peer.screenY = -point.y * vertical * height / (2 * point.z);
          peer.scale = clamp(-2 * point.z * labelWidth / (lens * width), 0.1, 11);
          labels.push(peer);
        }
      }
    }
    // in a queue of cars, let the nearest driver's name take precedence.
    labels.sort((a, b) => a.distance - b.distance);
    for (const peer of labels) {
      if (placed.some(p => Math.abs(p.screenX - peer.screenX) < labelWidth + 4 &&
          Math.abs(p.screenY - peer.screenY) < labelWidth / 4 + 3)) continue;
      placed.push(peer);
      if (!peer.plate) {
        peer.plate = plates.pop() || nameplate(scene);
        peer.plate.paint({ name: peer.name, color: peer.color, label: peer.tag });
      }
      const { tag } = peer.plate;
      tag.visible = true;
      tag.position.set(peer.pose.x, peer.labelHeight, peer.pose.z);
      tag.quaternion.copy(camera.quaternion);
      tag.scale.setScalar(peer.scale);
      // full strength up close, fading out between 85 and 115 m.
      tag.material.opacity = clamp((115 - peer.distance) / 30, 0, 1);
    }
    // recycle detailed models before taking any new slots. a four metre
    // bias keeps equally close drivers from swapping detail every frame.
    visible.sort((a, b) => a.priority - b.priority);
    const end = Math.min(detailLimit, visible.length);
    for (let i = 0; i < end; i++) visible[i].detail = true;
    for (const peer of peers.values()) if (!peer.detail) release(peer);
    for (let i = 0; i < end; i++) {
      const peer = visible[i];
      if (!peer.vehicle) {
        peer.vehicle = vehicles.pop() || createVehicle(scene, cars, undefined, gt, { remote: true });
        peer.vehicle.setDriverNumber?.(undefined);
        peer.vehicle.root.name = "online-car";
      }
      const { pose } = peer;
      peer.vehicle.update({
        ...pose, vehicle: models.has(pose.vehicle) ? pose.vehicle : "sedan", paint: pose.paint ?? peer.color,
        slip: 0, roadY: pose.roadY || undefined,
      }, dt, true, peer.carDist);
    }
    if (visible.length > detailLimit) distant ??= distantCars(scene, cars, ground);
    distant?.(visible);
    if (walkers.length) {
      people ??= createPeople(scene, renderer, () => walkers);
      for (const p of walkers) if (p.clothes) p.clothes.coat = p.paint;
    }
    if (people) people.update(local, dt);
    if (active) schedule();
  }
  // the minimap and the atlas read the latest peer positions.
  frame.peers = () => markers;

  return {
    frame,
    // leave the relay and take every peer out of the scene.
    close() {
      relay.close();
      clearPeers();
      me = null;
    },
  };
}

// ---- entry ----------------------------------------------------------------

// context comes from the city: scene, camera, renderer, cars, gt, view, signal,
// schedule, suggestPaint and attach(frame | undefined) to install the relay.
export function mountOnline(context) {
  const { view, signal, attach, schedule } = context;
  if (!onlineSupported() || !view || typeof attach !== "function") return null;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("dhaka-online.css", import.meta.url).href;
  view.append(css);

  let current = null, room = linkedRoom();
  const names = picker(signal);
  const rooms = friends(signal);
  const invited = () => display.offline(...(room ? ["Join friends · " + room, "বন্ধুদের রুমে যোগ দিন"] : []));
  const display = dock(view, signal, {
    async join() {
      const name = await names.ask();
      if (name && !current && !signal.aborted) start();
    },
    async rename() {
      // a rename reaches a live seat through the worker. no reconnect needed.
      await names.ask();
    },
    async friends() {
      const choice = await rooms.ask(room);
      if (!choice || choice.room === room || signal.aborted) return;
      room = choice.room;
      if (current) restart();
    },
    leave() {
      stop();
    },
  });
  function start() {
    current = session(context, display, (en, bn) => {
      // the relay ended the session: back to solo with a short reason.
      stop(en, bn);
    }, room);
    attach(current.frame);
    schedule();
  }
  function restart() {
    const ending = current;
    current = null;
    ending.close();
    start();
  }
  function stop(en, bn) {
    if (!current) return;
    const ending = current;
    current = null;
    ending.close();
    attach(undefined);
    if (en) {
      display.offline(en + " · Play online", bn + " · অনলাইনে খেলুন");
      display.toast(en, bn);
    } else invited();
    schedule();
  }
  invited();
  signal.addEventListener("abort", () => {
    current?.close();
    current = null;
    display.remove();
  }, { once: true });
  return { start, stop, get online() { return Boolean(current); }, get room() { return room; } };
}
