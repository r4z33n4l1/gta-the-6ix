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
import { forgetPass, onlineSupported, privacyNotice, remembered, requestPass, unavailable } from "./dhaka-guest.js";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const viewLimit = mobile ? 12 : 31;
const detailLimit = mobile ? 5 : 10;
const tagFont = 'bold 47px "Dhaka Bangla", system-ui, sans-serif';
const bnDigits = n => String(n).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d]);
const escape = text => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const bi = (en, bn) => `<span>${escape(en)}</span> <span class="dhaka-online-bn" lang="bn">${escape(bn)}</span>`;

// ---- motion ---------------------------------------------------------------

// ease between the close and distant update rates. an abrupt change in
// playback delay would make the driver reverse as they cross a boundary.
export class Motion {
  frames = [];
  interval = 80;
  delay = 120;
  sampled = 0;

  push({ pose, timestamp }, received) {
    const prev = this.frames.at(-1);
    if (prev && timestamp <= prev.timestamp) return;
    const gap = prev ? timestamp - prev.timestamp : 0;
    if (prev && (gap > 800 || received - prev.received > 800 || prev.pose.walking !== pose.walking ||
        Math.hypot(pose.x - prev.pose.x, pose.z - prev.pose.z) > Math.max(16, 2 + gap / 10))) this.frames.length = 0;
    let time = received;
    if (this.frames.length) {
      const predicted = prev.time + gap;
      time = Math.max(prev.time + 1, predicted + clamp(received - predicted, -5, 5));
      if (Math.abs(time - received) > 200) {
        this.frames.length = 0;
        time = received;
      }
    }
    if (this.frames.length) this.interval += (clamp(gap, 70, 350) - this.interval) * 0.5;
    else {
      this.interval = 80;
      this.delay = 120;
      this.sampled = received;
    }
    this.frames.push({ time, received, timestamp, pose });
    if (this.frames.length > 8) this.frames.shift();
  }

  sample(now) {
    if (!this.frames.length) return;
    const step = clamp(now - this.sampled, 0, 80) * 0.32;
    this.sampled = now;
    this.delay += clamp(clamp(this.interval + 40, 120, 370) - this.delay, -step, step);
    const at = now - this.delay;
    while (this.frames.length > 2 && this.frames[1].time <= at) this.frames.shift();
    const [a, b] = this.frames;
    if (!b || at < a.time) return a?.pose;
    const extra = Math.abs(b.pose.speed) > 0.1 ? Math.min(100, this.interval * 0.8) : 0;
    const t = (Math.min(at, b.time + extra) - a.time) / Math.max(1, b.time - a.time);
    const pose = { ...b.pose };
    for (const k of ["x", "z", "carX", "carZ", "roadY", "roadPitch"]) {
      const x = a.pose[k] || 0;
      pose[k] = x + ((b.pose[k] || 0) - x) * t;
    }
    for (const k of ["heading", "carHeading"]) {
      const delta = b.pose[k] - a.pose[k];
      pose[k] = a.pose[k] + Math.atan2(Math.sin(delta), Math.cos(delta)) * t;
    }
    return pose;
  }
}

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
      <ul></ul>
      <nav>
        <button type="button" class="dhaka-online-rename">${bi("Change name", "নাম বদলান")}</button>
        <button type="button" class="dhaka-online-leave">${bi("Play solo", "একা খেলুন")}</button>
      </nav>
    </section>`;
  const find = s => root.querySelector(s);
  const button = find(".dhaka-online-toggle"), message = find(".dhaka-online-status");
  const sheet = find("section"), list = find("ul"), heading = find("strong");
  let online = false;
  const toggle = open => {
    sheet.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  button.onclick = () => (online ? toggle(sheet.hidden) : actions.join());
  find(".dhaka-online-rename").onclick = () => {
    toggle(false);
    actions.rename();
  };
  find(".dhaka-online-leave").onclick = () => {
    toggle(false);
    actions.leave();
  };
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
  let total = 0;
  function say(en, bn) {
    const html = bi(en, bn);
    if (message.innerHTML !== html) message.innerHTML = html;
  }
  function population(value = total) {
    total = value;
    const count = Math.max(total, rows.size);
    const html = total ? bi("Dhaka · " + count + " online", "ঢাকা · " + bnDigits(count) + " অনলাইনে") : bi("Dhaka", "ঢাকা");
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
  offline();
  return {
    offline,
    status(en, bn) {
      online = true;
      root.dataset.state = "online";
      button.removeAttribute("aria-haspopup");
      clear();
      say(en, bn);
    },
    population,
    roster(players, me) {
      root.toggleAttribute("data-connected", true);
      const nearby = Math.max(0, players.length - 1);
      say(nearby + " nearby", "কাছাকাছি " + bnDigits(nearby));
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
        const name = player.name + (player.id === me ? " (you · আপনি)" : "");
        if (row.textContent !== name) row.textContent = name;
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

// ---- relay connection -----------------------------------------------------

// keep the relay session separate from the simulation. during a refresh,
// wait for a new welcome before retiring the previous connection.
function connect(signal, receive, status) {
  const url = new URL("/drive", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  let active, pending, lastReply, timeout, retry, refresh, failures = 0;
  let suspended = false, stopped = false;
  function send(packet) {
    if (active?.readyState !== WebSocket.OPEN || active.bufferedAmount > 16384) return false;
    active.send(JSON.stringify(packet));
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
  function open() {
    if (pending || suspended || stopped || signal.aborted) return;
    let ws;
    try {
      ws = pending = new WebSocket(url);
    } catch {
      pending = null;
      // report after the session has finished starting.
      setTimeout(() => status("Offline", "অফলাইন", true));
      return;
    }
    timeout = setTimeout(() => ws.close(), 10000);
    ws.onmessage = ({ data }) => {
      if (ws !== pending && ws !== active) return;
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
        refresh = setTimeout(open, 9 * 60 * 1000);
      }
      lastReply = performance.now();
      receive(packet, lastReply);
    };
    ws.onclose = disconnected;
    function disconnected({ code }) {
      if (ws !== active && ws !== pending) return;
      if (ws === active) {
        active = null;
        clearTimeout(refresh);
        if (pending) return;
      } else {
        pending = null;
        clearTimeout(timeout);
      }
      const final = {
        4001: ["Left online play", "অনলাইন ছেড়েছেন"],
        4002: ["Playing in another tab", "অন্য ট্যাবে খেলছেন"],
        1008: ["Offline", "অফলাইন"],
      }[code];
      if (final || failures >= 4) {
        stop();
        status(...(final || ["Offline", "অফলাইন"]), true);
        return;
      }
      if (!active) status("Reconnecting", "আবার সংযোগ হচ্ছে");
      clearTimeout(retry);
      retry = setTimeout(open, 1000 * 2 ** failures++);
    }
  }
  const heartbeat = setInterval(() => {
    if (!active) return;
    const now = performance.now();
    if (now - lastReply > 18000) active.close();
    else send({ type: "ping", echo: now });
  }, 5000);
  window.addEventListener("pagehide", () => { suspended = true; stop(); }, { signal });
  window.addEventListener("pageshow", e => {
    if (e.persisted && suspended) {
      suspended = false;
      open();
    }
  }, { signal });
  signal.addEventListener("abort", () => { clearInterval(heartbeat); stop(); }, { once: true });
  open();
  return {
    send,
    close() {
      stopped = true;
      send({ type: "leave" });
      clearInterval(heartbeat);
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
  function draw({ name, color }) {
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
    ctx.fillText(name, 212, 46, 278);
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

// one online session: a relay socket plus the peers it draws. returns the
// per-frame function the city calls with the local pose (null while hidden).
function session({ scene, camera, renderer, cars, gt, view, signal, schedule, suggestPaint }, display, ended) {
  const peers = new Map(), vehicles = [], plates = [], walkers = [], visible = [];
  const labels = [], placed = [];
  const point = new T.Vector3();
  const ground = surfaceHeight(scene);
  let people, distant, me, sent, lastSent = -Infinity, previous = 0;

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
  }
  function status(en, bn, final) {
    clearPeers();
    me = null;
    if (final) ended(en, bn);
    else display.status(en, bn);
    schedule();
  }
  function packet(m, now) {
    if (m.type === "population") {
      display.population(m.total);
      return;
    }
    if (m.type === "welcome" || m.type === "state") {
      if (m.type === "welcome") {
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
          if (current.name === player.name && current.color === player.color) continue;
          current.plate?.paint(player);
          current.name = player.name;
          current.color = player.color;
          current.actor.paint.set(player.color);
          continue;
        }
        peers.set(player.id, { ...player, motion: new Motion(), actor: {
          style: parseInt(player.color.slice(1), 16), gait: 0, scale: 1, look: 0,
          paint: new T.Color(player.color),
        } });
      }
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
  const relay = connect(signal, packet, status);

  function publish(local, now) {
    if (!me) return;
    if (!local) {
      // paused, on transit or flying: withdraw the street position.
      if (sent !== null && relay.send({ type: "away" })) sent = null;
      return;
    }
    if (now - lastSent < 70) return;
    // share the visible car only. credits, unlocks and other saved paints stay local.
    const { x, z, heading, carX, carZ, carHeading, walking, speed, steering, slip,
      impact, rpm, gear, throttle, brake, roadY, roadPitch, vehicle, paint } = local;
    const pose = { vehicle: vehicle === "trail" ? "trail" : "sedan", track: false, paint, x, z, heading,
      carX, carZ, carHeading, walking, speed, steering, slip, impact, rpm, gear, throttle, brake,
      roadY: roadY || 0, roadPitch: roadPitch || 0 };
    lastSent = now;
    const next = JSON.stringify(pose);
    if (next !== sent && relay.send({ type: "pose", pose })) sent = next;
  }

  function frame(local, now) {
    publish(local, now);
    const dt = clamp((now - previous) / 1000, 0, 0.08);
    previous = now;
    visible.length = walkers.length = labels.length = placed.length = 0;
    let active = false;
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
      const pose = local && peer.motion.sample(now);
      if (!pose) continue;
      const dist = Math.hypot(pose.x - local.x, pose.z - local.z);
      const carDist = Math.hypot(pose.carX - local.x, pose.carZ - local.z);
      if (Math.min(dist, carDist) > 240) continue;
      peer.pose = pose;
      // a restart can put several drivers on the same start point. keep the
      // local car and chase camera clear until their paths separate.
      const dx = pose.carX - local.carX, dz = pose.carZ - local.carZ;
      const overlap = Math.abs(dx * cos + dz * sin) < 1.9 && Math.abs(dx * sin - dz * cos) < 4.5;
      const duplicate = visible.some(p => (p.pose.carX - pose.carX) ** 2 + (p.pose.carZ - pose.carZ) ** 2 < 1.8 ** 2);
      const behind = Math.hypot(camera.position.x - pose.carX, camera.position.z - pose.carZ) < 3.2;
      point.set(pose.carX, (pose.roadY || 0) + 0.8, pose.carZ).applyMatrix4(camera.matrixWorldInverse);
      if (!overlap && !duplicate && !behind && carDist < 240 && point.z < 3.6 &&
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
      if (dist < 115 && (pose.walking || (!duplicate && !behind && !overlap))) {
        point.set(pose.x, y + 2.55, pose.z).applyMatrix4(camera.matrixWorldInverse);
        if (point.z < -1 && Math.abs(point.x * lens) < -point.z * (1 - labelWidth / width) &&
            Math.abs(point.y * vertical) < -point.z) {
          peer.distance = dist;
          peer.labelHeight = y + 2.55;
          peer.screenX = -point.x * lens * width / (2 * point.z);
          peer.screenY = -point.y * vertical * height / (2 * point.z);
          peer.scale = clamp(-2 * point.z * labelWidth / (lens * width), 0.1, 11);
          labels.push(peer);
        }
      }
      if (now - peer.motion.frames.at(-1).received < peer.motion.delay + 100) active = true;
    }
    // in a queue of cars, let the nearest driver's name take precedence.
    labels.sort((a, b) => a.distance - b.distance);
    for (const peer of labels) {
      if (placed.some(p => Math.abs(p.screenX - peer.screenX) < labelWidth + 4 &&
          Math.abs(p.screenY - peer.screenY) < labelWidth / 4 + 3)) continue;
      placed.push(peer);
      if (!peer.plate) {
        peer.plate = plates.pop() || nameplate(scene);
        peer.plate.paint(peer);
      }
      const { tag } = peer.plate;
      tag.visible = true;
      tag.position.set(peer.pose.x, peer.labelHeight, peer.pose.z);
      tag.quaternion.copy(camera.quaternion);
      tag.scale.setScalar(peer.scale);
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
        ...pose, vehicle: pose.vehicle ?? "sedan", paint: pose.paint ?? peer.color,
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

  let current = null;
  const names = picker(signal);
  const display = dock(view, signal, {
    async join() {
      const name = await names.ask();
      if (name && !current && !signal.aborted) start();
    },
    async rename() {
      // a rename reaches a live seat through the worker. no reconnect needed.
      await names.ask();
    },
    leave() {
      stop();
    },
  });
  function start() {
    current = session(context, display, (en, bn) => {
      // the relay ended the session: back to solo with a short reason.
      stop(en, bn);
    });
    attach(current.frame);
    schedule();
  }
  function stop(en, bn) {
    if (!current) return;
    const ending = current;
    current = null;
    ending.close();
    attach(undefined);
    display.offline(...(en ? [en + " · Play online", bn + " · অনলাইনে খেলুন"] : []));
    schedule();
  }
  signal.addEventListener("abort", () => {
    current?.close();
    current = null;
    display.remove();
  }, { once: true });
  return { start, stop, get online() { return Boolean(current); } };
}
