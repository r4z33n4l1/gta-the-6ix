// dhaka's transit: the shared street traffic plus boats on the water. this file
// replaces deck/transit.js in the dhaka build (city.js imports cityTransit from
// it). dhaka has no streetcars or subway (place.rail is false), so the rail
// view here rides the hatirjheel water taxi and the buriganga boats instead.
// boarding, the ticket and the camera follow the streetcar ride in the shared
// deck/transit.js; the timetable and boats live in water-service.js.
import { createTraffic } from "./traffic.js";
import { mobile } from "./mobile.js";
import { journey } from "./drive-controls.js";
import { sunlight } from "./time.js";
import { jetties, water } from "./water-routes.js";
import { WATER, boatPose, clamp, stopsAhead } from "./water-service.js";
import { BOARDING, kerbArrival, nearestJetty, waterNetwork } from "./water-network.js";
import { createBoatKit } from "./boats.js";
import { createRides, ICONS } from "./rides.js";
import { createNoka, nokaIcon } from "./noka.js";

// dhaka never loads the toronto streetcar and subway data.
export function transitData() {
  return Promise.resolve(null);
}

const boatIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M3 15h18l-2.5 4.5h-13z"/><path d="M6 15V9.5h11V15M9 9.5V7h5v2.5"/><path d="M2 21.5c2 0 2-1 4-1s2 1 4 1 2-1 4-1 2 1 4 1 2-1 4-1"/></svg>';

function label(el, value) {
  if (el.textContent !== value) el.textContent = value;
}
// english text and its bengali beside it, the way dhaka's hud credits do.
function bilingual(el, en, bn) {
  const key = en + "|" + (bn ?? "");
  if (el.dataset.text === key) return;
  el.dataset.text = key;
  const latin = document.createElement("span");
  latin.textContent = en;
  el.replaceChildren(latin);
  if (bn) {
    const bangla = document.createElement("span");
    bangla.lang = "bn";
    bangla.className = "dhaka-bn";
    bangla.textContent = bn;
    el.append(" ", bangla);
  }
}

export function cityTransit(view, scene, renderer, cars, district, assets, controls) {
  const trafficCamera = (camera) => (mobile && view.dataset.camera !== "driver" ? camera : null);
  const traffic = createTraffic(scene, district, cars, { sites: [] }, []);
  const { signal, focus, schedule, clock, sound, home, rig } = controls;
  const world = view.parentNode;
  const { lines, scenery, service } = waterNetwork();
  const kit = createBoatKit();
  const surface = kit.surface(water);
  scene.add(surface);
  const piers = kit.jetties(
    jetties.map((j) => ({ ...j, large: lines.some((l) => l.kind === "launch" && l.stops.some((s) => s.jetty === j)) })),
  );
  scene.add(piers);
  const meshes = new Map();

  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("transit.css", import.meta.url).href;
  const own = document.createElement("link");
  own.rel = "stylesheet";
  own.href = new URL("water.css", import.meta.url).href;
  view.append(css, own);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "transit water-board";
  button.innerHTML = boatIcon + "<span></span>";
  view.append(button);
  const pane = document.createElement("section");
  pane.className = "rail-view water-view";
  pane.hidden = true;
  pane.innerHTML = `
  <div class="rail-switch">
   <button type="button" class="back-street" aria-label="Return to street" title="Return to street (Esc)"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12H4m7-7-7 7 7 7" /></svg>Street</button>
  </div>
  <div class="rail-ticket">
   <span class="rail-badge water-badge" aria-hidden="true">${boatIcon}</span>
   <div class="rail-info">
    <label><strong></strong><svg viewBox="0 0 16 16" width="15" height="15"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2"/></svg><select aria-label="Boat line and direction"></select></label>
    <span class="rail-status" aria-live="polite"></span>
   </div>
   <button type="button" class="rail-angle water-alight" title="Get off (Enter)"></button>
   <button type="button" class="rail-angle water-angle" title="Switch view (C)"></button>
  </div>`;
  view.append(pane);
  const el = (s) => pane.querySelector(s),
    select = el("select");
  // mrt line 6 and the buses: their own pane, cameras and clock (rides.js).
  const rides = createRides({ view, scene, world, renderer, controls });
  // the nokas for hire at the ghats, rowed or ridden (noka.js). made before
  // the keys below, so its own keys are heard first while afloat.
  const noka = createNoka({ view, world, scene, district, controls });
  // what b and the transit button board: the nearest jetty, station or stop.
  let pick = null;
  // a start link (?start=mrt) names a ride to open once the street is ready:
  // "metro:<station>", "bus:<route>" or "water:<jetty id>".
  let station = null,
    stationDone = false;
  function openPending() {
    const [kind, name] = station.split(":");
    stationDone = true;
    if (kind === "water") return open(jetties.find((j) => j.id === name) ?? near);
    if (kind === "noka") return noka.rentAt(name);
    if (kind === "metro") {
      const k = rides.metro.stations.findIndex((st) => st.name === name);
      return rides.open({ kind, line: rides.metro, stop: Math.max(0, k) });
    }
    const line = rides.buses.find((l) => l.name === name) ?? rides.buses[0];
    const best = line.unique.reduce((a, st) =>
      Math.hypot(st.at[0] - lastPose.x, st.at[1] - lastPose.z) < Math.hypot(a.at[0] - lastPose.x, a.at[1] - lastPose.z) ? st : a,
    );
    rides.open({ kind: "bus", line, stop: best.index });
  }

  let mode = "",
    lastPose,
    near = null,
    choice = 0,
    alight = -1,
    view3 = 0,
    angle = 0,
    tilt = 0,
    range = 1;
  const views = ["Deck", "Bow", "Shore"];
  // every (line, direction) pair as a choice in the ticket's select.
  const choices = [];
  for (const line of lines)
    for (const dir of [1, -1]) {
      const end = dir > 0 ? line.stops.at(-1) : line.stops[0];
      choices.push({ line, dir, end });
    }
  const silent = () => ({ ...lastPose, speed: 0, rpm: 900, slip: 0, impact: 0, throttle: 0, walking: true });

  function stopName(stop) {
    return stop?.jetty ?? { name: "", bn: "" };
  }
  function redraw() {
    const boat = service.focus;
    if (!boat) return;
    const { line } = boat;
    pane.style.setProperty("--line", line.color);
    const c = choices[choice];
    bilingual(el("strong"), "To " + c.end.jetty.name, c.end.jetty.bn);
    el(".rail-badge").title = line.name;
    const ahead = stopsAhead(boat);
    const next = ahead[0];
    const status = el(".rail-status");
    const bridge = line.bridges.find((b) => boat.s >= b.from && boat.s <= b.to);
    if (boat.dwell > 0) {
      const here = line.stops[boat.called];
      bilingual(status, "At " + here.jetty.name + " · boarding", here.jetty.bn);
    } else if (bridge) bilingual(status, "Under " + bridge.name, null);
    else if (next) bilingual(status, "Next · " + next.jetty.name, next.jetty.bn);
    else bilingual(status, "Turning back", null);
    const off = el(".water-alight");
    const target = boat.dwell > 0 ? line.stops[boat.called] : next;
    const pending = alight >= 0 && line.stops[alight] === target;
    label(
      off,
      boat.dwell > 0 ? "Get off" : pending ? "Stopping · " + target.jetty.name : "Get off at " + (target?.jetty.name ?? "next"),
    );
    off.setAttribute("aria-pressed", String(pending));
    off.disabled = !target;
    label(el(".water-angle"), "View · " + views[view3]);
  }
  function board(index, at) {
    choice = index;
    const { line, dir } = choices[index];
    // board where we are when the line calls there, else at its first stop.
    let stop = line.stops.findIndex((s) => s.jetty === at);
    if (stop < 0) stop = dir > 0 ? 0 : line.stops.length - 1;
    // a terminal faces the boat back along its line.
    if ((stop === line.stops.length - 1 && dir > 0) || (stop === 0 && dir < 0)) {
      const flipped = choices.findIndex((c) => c.line === line && c.dir === -dir);
      choice = flipped;
    }
    service.board(line, stop, choices[choice].dir);
    alight = -1;
    view3 = 0;
    angle = tilt = 0;
    range = 1;
    select.value = String(choice);
    redraw();
  }
  // the car is left in the street at the jetty, not where it stopped: on the
  // pavement, a pontoon or a gangway. the next pose carries it there.
  let parking = false;
  function open(at = near) {
    if (!lastPose || world.dataset.flight === "true") return;
    if (!mode) {
      home();
      rig.park(lastPose);
      if (at && !lastPose.walking) {
        journey("walk", ...kerbArrival(at, district.roads));
        parking = true;
      }
    }
    clock.close();
    sound.leaveStreet();
    mode = "water";
    world.dataset.transit = "water";
    pane.hidden = false;
    select.replaceChildren();
    choices.forEach(({ line, end }, i) => select.add(new Option(line.name.split(" · ")[0] + " · to " + end.jetty.name, i)));
    // the first line that calls at this jetty, heading away from it.
    let index = 0;
    if (at) {
      const serving = choices.findIndex((c) => c.line.stops.some((s) => s.jetty === at) && c.end.jetty !== at);
      if (serving >= 0) index = serving;
    }
    sound.activate(silent());
    board(index, at);
    focus();
    schedule();
  }
  function close() {
    if (!mode) return;
    mode = "";
    pane.hidden = true;
    delete world.dataset.transit;
    service.leave();
    clock.close();
    rig.reset();
    rig.setMode("chase");
    sound.update(lastPose);
    renderer.shadowMap.needsUpdate = true;
    schedule();
    focus();
  }
  // step ashore at a jetty: on foot at the kerb of its nearest street.
  function ashore(jetty) {
    close();
    const [x, z, heading] = kerbArrival(jetty, district.roads);
    journey("walk", x, z, heading);
    focus();
    schedule();
  }
  function getOff() {
    const boat = service.focus;
    if (!boat) return;
    if (boat.dwell > 0) return ashore(boat.line.stops[boat.called].jetty);
    const next = stopsAhead(boat)[0];
    if (!next) return;
    const index = boat.line.stops.indexOf(next);
    alight = alight === index ? -1 : index;
    redraw();
  }
  function toggle() {
    if (noka.busy) noka.close();
    else if (mode) close();
    else if (rides.active) rides.close();
    else if (pick?.kind === "noka" && button.dataset.near?.startsWith("noka:")) noka.rent(pick.ghat);
    else if (pick && pick.kind !== "water" && pick.kind !== "noka") rides.open(pick);
    else open();
  }
  function cycle() {
    view3 = (view3 + 1) % views.length;
    angle = tilt = 0;
    range = 1;
    redraw();
    focus();
    schedule();
  }
  button.onclick = () => toggle();
  el(".back-street").onclick = close;
  el(".water-alight").onclick = getOff;
  el(".water-angle").onclick = cycle;
  select.onchange = () => {
    board(+select.value, service.focus?.dwell > 0 ? service.focus.line.stops[service.focus.called].jetty : null);
    focus();
    schedule();
  };
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target instanceof Node ? e.target : document.body;
      if (!mode) {
        if (target.closest?.("textarea,input,select,[contenteditable],dialog")) return;
        if (target !== document.body && !world.contains(target)) return;
        // b boards at a jetty, or opens the boats from anywhere on the ground.
        if (e.code === "KeyB" && !e.repeat && world.dataset.flight !== "true" && !lastPose?.room && !view.dataset.transitOpen && !rides.active) {
          e.stopPropagation();
          e.preventDefault();
          toggle();
        }
        return;
      }
      if (!world.contains(target)) return;
      if (e.target === select && !["Escape", "KeyB"].includes(e.code)) {
        e.stopPropagation();
        return;
      }
      if (e.target.matches?.("input[type=range]") && e.key.startsWith("Arrow")) return;
      if (e.key === "Escape" && !view.querySelector(".time-panel")?.hidden) {
        clock.close();
        e.stopPropagation();
        return;
      }
      if (["Enter", "Tab", "Space"].includes(e.code) && e.target.closest?.(".rail-view button,.tools button,.time-panel")) return;
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === "KeyC") cycle();
      if (e.code === "Enter" || e.code === "KeyG") getOff();
      if (e.code === "Escape" || e.code === "KeyB") close();
      if (e.code === "KeyN") clock.next();
    },
    { signal, capture: true },
  );
  world.addEventListener(
    "wheel",
    (e) => {
      if (mode) {
        range = clamp(range + e.deltaY * 0.001, 0.6, 1.8);
        e.preventDefault();
      }
    },
    { passive: false, signal },
  );

  function cameraView(camera, boat) {
    const p = boatPose(boat);
    const level = WATER + 0.2; // the camera glides over a bridge the boat ducks beneath
    const yaw = Math.atan2(p.dx, p.dz) + angle;
    const top = meshes.get(boat)?.top ?? 3;
    const length = boat.line.class.length;
    let from, at;
    if (view3 === 1) {
      // from the bow, looking ahead along the water.
      const bx = p.x + p.dx * (length * 0.32),
        bz = p.z + p.dz * (length * 0.32);
      from = [bx, level + Math.min(top, 4) * 0.75 + tilt * 3, bz];
      at = [bx + Math.sin(yaw) * 30, level + 1 - tilt * 25, bz + Math.cos(yaw) * 30];
    } else if (view3 === 2) {
      // from the shore side, low over the water, the boat passing.
      const reach = (length * 1.8 + 10) * range;
      const side = yaw + Math.PI / 2;
      from = [p.x + Math.sin(side) * reach, level + 2.2 + tilt * reach, p.z + Math.cos(side) * reach];
      at = [p.x, level + top * 0.4, p.z];
    } else {
      // on deck behind the stern, above the wake.
      const reach = (length * 1.25 + 9) * range;
      from = [p.x - Math.sin(yaw) * reach, level + top + 3.2 + tilt * reach, p.z - Math.cos(yaw) * reach];
      at = [p.x + p.dx * length * 0.3, level + top * 0.55, p.z + p.dz * length * 0.3];
    }
    camera.position.set(from[0], Math.max(WATER + 0.9, from[1]), from[2]);
    camera.up.set(0, 1, 0);
    camera.lookAt(...at);
    camera.fov = (view3 === 1 ? 70 : 50) + clamp((1.2 - camera.aspect) * 34, 0, 26);
    camera.updateProjectionMatrix();
  }

  // draw every boat near the eye; free the rest.
  function draw(eye, flight, lights) {
    const cutoff = flight ? 2600 : 1500;
    for (const boat of service.fleet) {
      const p = boatPose(boat);
      const d = Math.hypot(p.x - eye.x, p.z - eye.z);
      let model = meshes.get(boat);
      if (d > cutoff + 150) {
        if (model) {
          model.dispose();
          meshes.delete(boat);
        }
        continue;
      }
      if (!model) {
        model = kit.create(boat.line.kind, boat.line.color);
        meshes.set(boat, model);
        scene.add(model.group);
      }
      model.group.visible = d < cutoff;
      if (model.group.visible) model.update(p, lights);
    }
  }

  function update(pose, dt, flight, hour, camera, walkers, closedRoad) {
    lastPose = pose;
    if (parking && pose.walking) {
      parking = false;
      if (mode) rig.park(pose);
    }
    if (flight && mode) close();
    if (flight && noka.busy) noka.close();
    // the noka's eye while afloat; its hire button while on foot near a ghat.
    const nokaEye = noka.update(pose, dt, camera, hour, Boolean(flight || mode || rides.active));
    service.update(dt);
    const boat = mode ? service.focus : null;
    if (boat?.arrived && alight >= 0 && boat.called === alight) {
      ashore(boat.line.stops[alight].jetty);
    }
    if (station && !stationDone && !flight && !mode && !rides.active && !noka.busy) openPending();
    const riding = mode ? service.focus : null;
    const rideEye = rides.update(pose, dt, flight, hour, camera, traffic.fleet);
    let eye = rides.active ? rideEye : nokaEye ?? (flight || pose);
    if (riding) {
      const p = boatPose(riding);
      const heading = Math.atan2(p.dx, -p.dz);
      eye = { ...pose, x: p.x, z: p.z, heading, carX: p.x, carZ: p.z, carHeading: heading, speed: 0, walking: true, spectating: true };
      cameraView(camera, riding);
      redraw();
    }
    draw(riding || rides.active || nokaEye ? eye : flight || pose, flight, sunlight(hour).lights);
    surface.visible = piers.visible = !flight || flight.y < 2500;
    const moving = walkers.update(eye, dt, flight, hour, closedRoad);
    // street traffic yields to the transit buses as toronto's does to streetcars.
    const driving = traffic.update(eye, dt, flight, hour, walkers.people, rides.vehicles, closedRoad, trafficCamera(camera));
    if (!mode && !rides.active && !flight && !noka.busy) {
      const { jetty, distance } = nearestJetty(pose.x, pose.z);
      const slow = Math.abs(pose.speed || 0) < 4;
      const at = distance < BOARDING && slow ? jetty : null;
      // the jetty, the station or the bus stop whose boarding area is nearest.
      const ride = rides.nearest(pose);
      const water = { kind: "water", jetty, distance, radius: BOARDING, en: jetty.name, bn: jetty.bn };
      // a ghat's noka competes with the taxi jetty, the station and the stop.
      const boat = noka.nearest(pose);
      const best = [ride, boat].filter(Boolean).reduce((a, b) => (b.distance - b.radius < a.distance - a.radius ? b : a), water);
      const near_ = slow && best.distance < best.radius ? best : null;
      const key = near_ ? near_.kind + ":" + near_.en : "";
      if (at !== near || key !== button.dataset.near || !button.dataset.ready) {
        near = at;
        pick = near_ ?? best;
        button.dataset.ready = "true";
        button.dataset.near = key;
        const span = button.querySelector("span");
        const verb = { water: "Board", metro: "MRT", bus: "Bus", noka: "Noka" }[pick.kind];
        if (near_) bilingual(span, verb + " · " + near_.en, near_.bn);
        else bilingual(span, "Transit", "যাতায়াত");
        button.querySelector("svg").outerHTML = pick.kind === "water" ? boatIcon : pick.kind === "noka" ? nokaIcon : ICONS[pick.kind];
        button.title = near_ ? verb + " at " + near_.en + " (B)" : "Ride Dhaka's metro, buses, boats and nokas (B)";
        button.dataset.jetty = near && best.kind === "water" ? near.id : "";
        // the regional metro panel leaves b to these while one is near.
        if (near_) view.dataset.jettyNear = key;
        else delete view.dataset.jettyNear;
        if (near_) view.dataset.transitNear = key;
        else delete view.dataset.transitNear;
      }
    }
    for (const [key, value] of [
      ["traffic", traffic.count],
      ["boats", meshes.size],
      ["pedestrians", walkers.count],
    ]) {
      if (view.dataset[key] !== String(value)) view.dataset[key] = String(value);
    }
    return { eye, fleet: traffic.fleet, active: moving || driving || meshes.size > 0 || Boolean(mode) || rides.active || rides.moving || noka.busy };
  }

  return {
    get active() {
      return !!mode || rides.active || noka.active;
    },
    // the boats drawn near the eye, for the water's wakes and the swimmers
    // who keep clear of them (water-effects.js): position, heading, surface,
    // wake and hull length.
    get boats() {
      const out = [];
      for (const boat of meshes.keys()) out.push({ ...boatPose(boat), length: boat.line.class.length });
      out.push(...noka.boats);
      return out;
    },
    // the boat's position while riding, for streaming the regional world.
    get rider() {
      if (noka.active) return noka.rider;
      if (rides.active) return rides.rider;
      if (!mode || !service.focus) return null;
      const p = boatPose(service.focus);
      return { ...lastPose, x: p.x, z: p.z, speed: 0, walking: true, spectating: true };
    },
    toggleSound() {
      sound.toggle(silent());
    },
    update,
    // the noka's dive to the lakebed draws its own world (underwater.js).
    underground: (dt) => noka.underground(dt, renderer),
    mute() {},
    openStation(spec) {
      if (spec !== station) {
        station = spec;
        stationDone = false;
      }
    },
    toggle,
    close() {
      close();
      rides.close();
      noka.close();
    },
    board: open,
    rides,
    drag(dx, dy) {
      if (noka.active) return noka.drag(dx, dy);
      if (rides.active) return rides.drag(dx, dy);
      angle += (view3 === 1 ? -1 : 1) * dx * 0.005;
      tilt = clamp(tilt + (view3 === 1 ? 1 : -1) * dy * 0.003, -0.25, 0.8);
    },
    dispose() {
      for (const m of meshes.values()) m.dispose();
      meshes.clear();
      surface.removeFromParent();
      surface.geometry.dispose();
      piers.removeFromParent();
      piers.traverse((o) => o.geometry?.dispose());
      kit.dispose();
      traffic.dispose();
      rides.dispose();
      noka.dispose();
      button.remove();
      pane.remove();
      css.remove();
      own.remove();
    },
  };
}
