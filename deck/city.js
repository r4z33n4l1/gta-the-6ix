import { createPlaces } from "./places.js";
import { createGarage } from "./garage.js";
import { approaches, highwaySigns } from "./gardiner.js";
import { place } from "./location.js";
import { hosted } from "./hosted.js";
// exact owns the simulation. this camera reads the published local pose in metres.
import { createLiveAir } from "./live-air.js";
import { createWeather } from "./weather.js";
import { cityConditions } from "./conditions.js";
import { mapExplorer } from "./map-explorer.js";
import { districtArrivals } from "./road-arrival.js";
import { carriageways } from "./carriageways.js";
import { journey, startGrid } from "./drive-controls.js";
import { controllers } from "./controllers.js";
import { pauseMenu } from "./pause.js";
import * as T from "./three.js";
import { applyMaterials, textures } from "./surfaces.js";
import { readouts } from "./readouts.js";
import { loadCars, parkCars } from "./parking.js";
import { plantTrees } from "./trees.js";
import { createCameraRig } from "./camera.js";
import { navigation } from "./navigation.js";
import { createProps } from "./props.js";
import { streetClearance, surfaceHeight } from "./spatial.js";
import { createRaces } from "./race.js";
import { createAircraft } from "./aircraft.js";
import { loadRegion } from "./horizon.js";
import { mobile } from "./mobile.js";
import { createAirTraffic } from "./air-traffic.js";
import { createAirfield } from "./airfield.js";
import { flightPose, createInstruments } from "./flight-deck.js";
import { crowdActivity } from "./activity.js";
import { createPedestrians } from "./pedestrians.js";
import { createRaccoons } from "./raccoons.js";
import { raccoonLife } from "./wildlife.js";
import { cityClock } from "./clock.js";
import { createTime } from "./time.js";
import { cityTransit, transitData } from "./transit.js";
import { createAudio } from "./audio.js";
import { modelLoader, releaseDecoder } from "./models.js";
import { qualityGovernor } from "./quality.js";

async function environment(name) {
  const file = new URL("materials/" + name + "_hdri.hdr", import.meta.url);
  // a build may store the radiance file gzipped under the same name (dhaka's
  // does); the browser inflates it and hands the same bytes to the loader.
  const response = await fetch(file);
  if (!response.ok) throw Error("Missing environment " + name);
  let bytes = await response.blob();
  const magic = new Uint8Array(await bytes.slice(0, 2).arrayBuffer());
  if (magic[0] === 0x1f && magic[1] === 0x8b)
    bytes = await new Response(bytes.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
  const url = URL.createObjectURL(bytes);
  try {
    const image = await new T.HDRLoader().loadAsync(url);
    image.mapping = T.EquirectangularReflectionMapping;
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// a macrotask boundary between heavy setup stages, so input, the host's
// own messages and a test driver's evaluations get answered while the city
// loads. a posted message avoids the 4 ms floor of nested timeouts.
function breathe() {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

// send every texture the scene holds to the gpu a few at a time. the first
// frame would otherwise upload them all in one long task.
async function uploadTextures(renderer, scene, signal) {
  const textures = new Set();
  const collect = (value) => value?.isTexture && !value.isRenderTargetTexture && textures.add(value);
  scene.traverse((object) => {
    for (const material of [object.material].flat()) {
      if (!material) continue;
      for (const value of Object.values(material)) collect(value);
      for (const uniform of Object.values(material.uniforms ?? {})) collect(uniform?.value);
    }
  });
  let since = performance.now();
  for (const texture of textures) {
    if (signal.aborted) return;
    renderer.initTexture(texture);
    if (performance.now() - since > 30) {
      await breathe();
      since = performance.now();
    }
  }
}

function mount(world) {
  const readout = readouts(world);
  const startId = new URLSearchParams(location.search).get("start");
  const arrival = place.starts?.find(({ id }) => id === startId);
  const view = document.createElement("div");
  view.className = "road-view";
  world.dataset.city = place.key;
  view.innerHTML = `
    <div class="tools">
      <button class="sound" type="button" title="Enable sound" aria-label="Sound" aria-pressed="false">
        <svg viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3z"/><path class="waves" d="M16 8q4 4 0 8m3-11q7 7 0 14"/><path class="mute" d="m16 9 6 6m0-6-6 6"/></svg>
      </button>
      <button class="camera" type="button" title="Switch camera (C)" aria-label="Switch camera">
        <svg viewBox="0 0 24 24"><path d="M4 7h3l2-3h6l2 3h3q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2Z"/><circle cx="12" cy="13" r="4"/></svg>
        <span>Camera</span>
      </button>
      <button class="look" type="button" title="Look at ${place.towerName} (T)">${place.towerName}</button>
    </div>
    <button class="atlas" type="button" aria-label="District map" aria-expanded="false" title="Open map (M)">
      <canvas aria-hidden="true"></canvas>
      <span class="map-footer"><span class="street"></span><span class="pin-help">Drag to pan · Tap a road or event</span><span class="map-control">M</span></span>
    </button>
    <div class="road-help"><span><b>W S</b> <span class="forward">Drive</span></span><span><b>A D</b> <span class="turn">Steer</span></span><span class="drift"><b>Space</b> Handbrake</span><span class="drift"><b>Q</b> Look back</span><span>Drag to look</span></div>
    <div class="tach" aria-hidden="true"><b>1</b><i></i></div>
    <div class="notice" role="status"></div>
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
    <div class="loading" role="status">Loading ${place.title}</div>`;
  world.append(view);
  const el = (selector) => view.querySelector(selector);
  const status = el(".loading"),
    look = el(".look"),
    map = el(".atlas");
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(86, 1, 0.15, 1900);
  const events = new AbortController();
  const { signal } = events;
  const detachHud = place.setupHud?.(world);
  if (detachHud) signal.addEventListener("abort", detachHud, { once: true });
  const sound = createAudio(el(".sound"), signal);
  let walkers, wildlife, raccoons, transit, weather, places, garage, regional;
  let initialTrip, pendingArrival, online, gameplay;
  let renderer, rig, drag, frame, timer, lighting, drawMap, bounds, trees, races, props, parking, parked, governor, landmarks;
  let broken = "",
    lastBroken,
    wasMoving = false;
  const instruments = createInstruments(view, signal);
  let flight = null,
    lastFlight = "",
    roadRig,
    airRig,
    airTraffic,
    liveAir,
    airfield;
  let groundView = "chase";
  const tach = el(".tach");
  const rpm = tach.querySelector("i");
  const gear = tach.querySelector("b");
  let pose,
    lastPose,
    lastHour = 15,
    lastTime,
    ready = false,
    driveMode = "chase";

  // only local time stops. peer interpolation and live feeds use wall time.
  let pausedAt = null, pausedMs = 0;
  const gameTime = (time = performance.now()) => (pausedAt ?? time) - pausedMs;
  const clock = cityClock(view, { schedule, focus, signal, gameTime });
  const pause = pauseMenu(world, view, {
    signal,
    focus,
    ready: () => ready && !status.isConnected,
    info: () => ({
      online: Boolean(online),
      flight: Boolean(flight),
      location: flight ? flight.airline.model : transit.active ? "Transit" : el(".street").textContent,
      canRestart: !transit.active && !races.replay.active && !races.open && !garage?.open && !pose.room,
    }),
    change(paused) {
      const now = performance.now();
      sound.setPaused(paused);
      if (paused) {
        pausedAt = now;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        frame = 0;
        if (drag && world.hasPointerCapture(drag.id)) world.releasePointerCapture(drag.id);
        drag = null;
        transit.mute?.();
        online?.(null, now);
      } else {
        pausedMs += now - pausedAt;
        pausedAt = lastTime = null;
        resize();
      }
    },
  });
  const conditions = cityConditions(view, { schedule, signal });
  // a city may report anonymous session health (dhaka's telemetry.js).
  const health = place.telemetry?.({ view, signal, phone: mobile, quality: () => governor?.step ?? 0, paused: () => pausedAt !== null });
  for (const file of ["conditions", "events", "controllers", "garage", "flight-speed", "map-explorer", "pause", "radio"]) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = new URL(file + ".css", import.meta.url).href;
    view.append(css);
  }
  function focus() {
    world.focus({ preventScroll: true });
  }
  function schedule() {
    clearTimeout(timer);
    if (ready && pausedAt === null && !frame) frame = requestAnimationFrame(draw);
  }
  function label(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }
  function draw(timestamp) {
    frame = 0;
    if (!pose || !ready || pausedAt !== null) return;
    const now = gameTime(timestamp);
    // cached assets can finish before exact publishes its initial pose. the
    // first frame with both is the first safe time to send a journey command.
    if (initialTrip) {
      initialTrip();
      initialTrip = null;
    }
    if (status.isConnected && pendingArrival) return;
    governor.frame(timestamp);
    health?.frame(timestamp);

    const dt = lastTime ? Math.min(0.05, Math.max(0, (now - lastTime) / 1000)) : 1 / 60;
    lastTime = now;
    if (transit.underground(dt)) {
      online?.(null, timestamp);
      schedule();
      return;
    }
    const replay = races.replay.frame(now);
    // a city's water (dhaka's water-effects.js): sets the car's and the
    // swimmer's height on the pose before anything reads it, draws splashes
    // and swimmers, and says whether it is still animating.
    const wet = flight || transit.active || replay ? false : gameplay?.water?.(pose, dt, { camera, transit, sound, hour: lastHour, sky: conditions.kind });
    // a rider on a boat, the metro or a bus is shown where they are, without a car.
    // a passenger in a hired rickshaw or cng shares a rider marker, like transit.
    const passenger = !flight && !transit.active && gameplay?.riding;
    const riding = (transit.active && !flight && { kind: world.dataset.transit || "boat", at: transit.rider ?? camera.position }) || passenger;
    online?.(flight || transit.active || pose.room || replay || passenger ? null : pose, timestamp, riding);
    garage?.update(pose, flight || transit.active || replay);
    const driver = replay ? { ...replay.pose, replay: true } : pose;
    const damage = replay?.broken ?? broken;
    parking.sync(replay?.parked ?? parked);
    const subject = flight || driver;
    if (flight && !airRig) airRig = createAircraft(scene, camera);
    rig = flight ? airRig : roadRig;
    const hour = replay?.hour ?? clock.update(now);
    lastHour = hour;
    if (places?.update(driver, dt, hour, flight || transit.active || replay, renderer)) {
      schedule();
      return;
    }
    regional?.position(driver);
    if (regional) {
      // a city's transit may carry the player away from the parked car (dhaka's
      // boats); stream the regional world around the rider instead.
      regional.update(transit.rider || driver, dt, hour, flight, liveAir(flight, dt, conditions.planes));
    } else if (place.flight) {
      airfield(flight, dt, hour);
      airTraffic(flight, dt, liveAir(flight, dt, conditions.planes));
    }
    const animating = !transit.active && rig.update(subject, dt);
    if (view.dataset.camera !== rig.mode) {
      view.dataset.camera = rig.mode;
      label(
        el(".camera span"),
        rig.mode === "driver" && (flight || !pose.walking)
          ? "Cockpit"
          : { chase: "Chase", driver: "Driver", cinematic: "Cinema", free: "Free look" }[rig.mode] ||
              "Camera",
      );
    }
    const viewName =
      rig.mode === "tower" || rig.mode === "intro"
        ? flight
          ? "Plane view"
          : "Road view"
        : flight
          ? rig.landmark
          : place.towerName;
    if (look.textContent !== viewName) {
      label(look, viewName);
      look.title = viewName + " (T)";
    }

    const { eye, fleet, signal: trafficSignal, active: peopleMoving } = transit.update(
      driver,
      dt,
      flight,
      hour,
      camera,
      walkers,
      races.closedRoad,
    );
    const darkness = lighting.update(eye, hour, flight, damage);
    landmarks?.update?.(darkness);
    const animals = wildlife?.update(
      eye, dt, darkness, fleet, walkers.people, flight || replay || races.closedRoad || driver.room,
    );
    if (animals) {
      raccoons.draw(animals);
      if (view.dataset.raccoons !== String(animals.length)) view.dataset.raccoons = String(animals.length);
    }
    regional?.light(camera, hour, flight);
    const sky = replay?.weather ?? conditions.kind;
    const precipitation = weather.update(camera, dt, sky, hour, flight, eye);
    if (!flight) {
      const inside = rig.mode === "driver" && !driver.walking && !transit.active;
      sound.street(eye, fleet, walkers.people, camera, sky, hour, inside);
    }
    trees?.(flight || eye);
    if (mobile) parking.detail(camera.position);
    if (lastBroken !== damage) {
      if (lastBroken && !damage.startsWith(lastBroken)) props.sync("");
      const hits = props.sync(damage);
      if (hits && !replay) sound.crash(pose);
      renderer.shadowMap.needsUpdate = true;
      lastBroken = damage;
    }
    const flying = props.update(driver, dt);
    if (wasMoving && !props.active) renderer.shadowMap.needsUpdate = true;
    wasMoving = Boolean(props.active);
    if (view.dataset.flying !== String(props.active)) view.dataset.flying = String(props.active);
    const racing = replay
      ? races.replay.playing
      : !transit.active && !flight && races.update(pose, now, broken, parked, hour);
    const playing = gameplay?.update(pose, {
      dt, busy: Boolean(flight || transit.active || replay), raceBusy: races.busy, hour, fleet, traffic: trafficSignal,
    });
    // the cockpit reads the corner map's canvas in this same frame.
    const zooming =
      !flight && !transit.active && !replay && !regional?.outside(pose) && drawMap(pose, online?.peers ? { ...races.state, peers: online.peers() } : races.state, dt);
    if (!flight && !transit.active) roadRig.cabin(driver, hour, sky, dt);
    // a hired ride's seat, follow or look-around view replaces the walker's eye.
    if (!flight && !transit.active && !replay) gameplay?.camera?.(camera, dt);
    if (status.isConnected && arrival?.station) {
      transit.openStation(arrival.station);
      transit.underground(dt);
    } else renderer.render(scene, camera);
    if (status.isConnected) {
      status.remove();
      focus();
    }
    if (flight && !regional) drawMap.flight(flight);
    if (
      online ||
      regional ||
      zooming ||
      precipitation ||
      peopleMoving ||
      animals?.length ||
      animating ||
      wet ||
      racing ||
      playing ||
      flying ||
      subject.speed ||
      subject.impact ||
      (flight && flight.state !== 5)
    )
      schedule();
    else if (clock.active) timer = setTimeout(schedule, 500);
  }
  function resize() {
    if (!renderer || pausedAt !== null) return;
    const { clientWidth: w, clientHeight: h } = view;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    schedule();
  }
  function readFlight() {
    const raw = readout.text("flight") || "";
    if (!ready || raw === lastFlight) return false;
    const previous = flight;
    flight = flightPose(raw, regional?.runways, previous);
    lastFlight = raw;
    if (Boolean(previous) !== Boolean(flight)) {
      drag = null;
      world.dataset.flight = String(Boolean(flight));
      world.dataset.walking = String(!flight && pose.walking);
      renderer.shadowMap.needsUpdate = true;
      clock.close();
      if (map.ariaExpanded === "true") toggleMap();
      if (flight) {
        races.suspend();
        roadRig.park(pose);
        groundView = driveMode;
        driveMode = "chase";
        camera.far = regional ? 96000 : 11500;
        camera.near = 0.55;
      } else {
        instruments(null);
        airRig?.hide();
        camera.far = 1900;
        camera.near = 0.15;
        driveMode = groundView;
        roadRig.reset();
        roadRig.setMode(driveMode);
      }
      camera.updateProjectionMatrix();
      focus();
    }
    if (flight) {
      if (pendingArrival?.departure) pendingArrival = null;
      // scale the teleport threshold so fast-forward keeps the current camera.
      if (
        previous &&
        ((flight.state === 0 && previous.state !== 0) ||
          Math.hypot(flight.x - previous.x, flight.z - previous.z) >
            50 * Math.max(previous.rate, flight.rate))
      ) {
        airRig?.hide();
        driveMode = "chase";
      }
      if (flight.state === 5 && previous?.state !== 5) sound.crash(previous || flight);
      if (flight.state === 4 && previous?.state !== 4) sound.beep(true);
      world.dataset.aircraft = flight.jet ? "jet" : "prop";
      world.dataset.airport = flight.airport;
      instruments(flight);
    }
    sound.update(flight || pose);
    schedule();
    return true;
  }
  function readPose() {
    // exact reconciles the canvas children when the flight controls mount or unmount.
    // keep the same renderer and its loaded scene through that transition.
    if (view.parentNode !== world) world.append(view);
    readFlight();
    const raw = readout.text("city-pose");
    // the speed readout changes most frames while driving: write it in place too.
    readout.element("speed");
    const nextParked = readout.text("parked") || "";
    const nextBroken = readout.text("broken") || "";
    const damage = Number(readout.text("damage")) || 0;
    const room = readout.text("room") || "";
    const ticks = Number(readout.text("ticks")) || 0;
    const water = readout.text("water") || "";
    if (
      !raw ||
      (raw === lastPose &&
        water === pose?.water &&
        parked === nextParked &&
        nextBroken === broken &&
        damage === pose?.damage &&
        room === pose?.room &&
        ticks === pose?.ticks)
    )
      return;
    broken = nextBroken;
    parked = nextParked;
    const values = raw.split(",").map(Number);
    if (values.length !== 15 || !values.every(Number.isFinite)) return;
    lastPose = raw;
    const [
      x,
      z,
      heading,
      carX,
      carZ,
      carHeading,
      onFoot,
      speed,
      steering,
      slip,
      impact,
      engineRpm,
      transmission,
      throttle,
      brake,
    ] = values;
    const highway = readout.text("highway");
    const [carriageway, roadY, roadPitch] = highway ? highway.split(",").map(Number) : [];
    if (!place.regional && carriageway && !pose?.carriageway && races) races.navigate(null, "");
    const walking = Boolean(onFoot);
    if (pose?.walking !== walking) {
      world.dataset.walking = String(walking);
      label(el(".forward"), walking ? "Walk" : "Drive");
      label(el(".turn"), walking ? "Turn" : "Steer");
    }
    if (
      pendingArrival &&
      !pendingArrival.departure &&
      !walking &&
      !flight &&
      Math.hypot(x - pendingArrival.x, z - pendingArrival.z) < 6
    )
      pendingArrival = null;
    const distance = Math.hypot(x - carX, z - carZ);
    const canInteract = walking ? distance <= 3.5 : !carriageway && Math.abs(speed) <= 1.5;
    if (world.dataset.near !== String(canInteract)) world.dataset.near = String(canInteract);
    const reverse = !walking && speed < -0.1;
    if (world.dataset.reverse !== String(reverse)) world.dataset.reverse = String(reverse);
    let message = "";
    if (bounds) {
      const [n, e, s, w] = bounds;
      if (!place.regional && Math.min(x - n, s - x, z - e, w - z) < 16) message = "Edge of district";
      else if (walking && !canInteract) message = "Car · " + Math.round(distance) + " m";
    }
    label(el(".notice"), message);
    pose = {
      room,
      damage,
      water,
      ...garage?.selection,
      carriageway,
      roadY,
      roadPitch,
      x,
      z,
      heading,
      carX,
      carZ,
      carHeading,
      walking,
      speed,
      steering,
      slip,
      impact,
      ticks,
      rpm: engineRpm,
      gear: transmission,
      throttle,
      brake,
    };
    label(gear, transmission < 0 ? "R" : String(transmission));
    rpm.style.transform = "scaleX(" + Math.min(1, engineRpm / 7400) + ")";
    tach.classList.toggle("redline", engineRpm >= 6500);
    if (!flight && !transit?.active) sound.update(pose);
    schedule();
  }
  function setMode(mode) {
    if (!rig) return;
    if (["driver", "chase", "cinematic"].includes(mode)) driveMode = mode;
    rig.setMode(mode);
    focus();
    schedule();
  }
  function toggleMap(open = map.getAttribute("aria-expanded") !== "true", course) {
    clock.close();
    if (open && regional && (flight || regional.outside(pose))) return regional.toggle();
    races?.board.map(open && !flight, course);
    view.classList.toggle("event-map", open && !flight);
    map.setAttribute("aria-expanded", String(open));
    label(el(".map-control"), open ? "Close" : "M");
    drawMap?.explorer?.toggle(open, !!flight);
    map.title = open ? "Close map (M)" : "Open map (M)";
    focus();
    schedule();
  }
  map.addEventListener(
    "click",
    (e) => {
      if (map.ariaExpanded === "true" && e.detail && e.target === el(".atlas canvas")) return;
      toggleMap();
    },
    { signal },
  );
  el(".sound").addEventListener(
    "click",
    () => {
      if (transit?.active) transit.toggleSound();
      else sound.toggle(flight || pose);
      focus();
    },
    { signal },
  );
  el(".camera").addEventListener(
    "click",
    () => {
      if (!rig || (!flight && pose?.walking)) return;
      setMode({ chase: "driver", driver: "cinematic", cinematic: "chase" }[rig.mode] || driveMode);
    },
    { signal },
  );
  look.addEventListener(
    "click",
    () => {
      if (!rig) return;
      setMode(rig.mode === "tower" || rig.mode === "intro" ? driveMode : "tower");
    },
    { signal },
  );
  world.addEventListener(
    "click",
    (e) => {
      if (e.target.closest("[data-testid=restart]")) {
        if (map.ariaExpanded === "true") toggleMap();
        rig?.reset?.();
        walkers?.reset?.();
        wildlife?.reset();
        races?.reset();
        setMode("chase");
      }
      if (e.target.closest("[data-action]")) focus();
    },
    { signal, capture: true },
  );
  world.addEventListener(
    "dblclick",
    (e) => {
      if (!transit?.active && !e.target.closest("button,a,.time-panel,.car-radio")) setMode(driveMode);
    },
    { signal },
  );
  world.addEventListener(
    "keydown",
    (e) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || !ready) return;
      if (sound.radio.key(e)) return;
      if (["KeyM", "KeyR", "KeyN", "KeyV", "KeyB", "KeyH"].includes(e.code)) sound.radio.close();
      if (map.ariaExpanded === "true" && drawMap.explorer.key(e)) return;
      if (e.code === "KeyV" && !flight) {
        garage?.toggle();
        return;
      }
      if (garage?.open) {
        garage.close();
        if (e.key === "Escape") return;
      }
      if (races.replay.active) {
        races.replay.key(e);
        return;
      }
      if (e.key === "Escape" && !el(".time-panel").hidden) {
        clock.close();
        return;
      }
      if (e.code === "KeyR" && !flight) {
        if (map.ariaExpanded === "true") toggleMap();
        clock.close();
        races.toggle();
        return;
      }
      if (races.open) {
        if (e.key === "Escape") races.toggle(false);
        return;
      }
      if (e.key === "Escape") {
        if (map.ariaExpanded === "true") toggleMap();
        else if (world.hasAttribute("data-clean")) world.removeAttribute("data-clean");
        else if (rig.mode === "free" || rig.mode === "tower") setMode(driveMode);
        else {
          e.preventDefault();
          pause();
        }
        return;
      }
      if (e.code === "Enter" && e.target === world && !flight && races.board.approachKey()) return;
      if (e.code === "KeyG" && !place.regional && place.flight && !flight && !transit.active && !pose?.room) {
        if (map.ariaExpanded === "true") toggleMap(false);
        races.navigate(null, "");
        clock.close();
        roadRig.reset();
        setMode(driveMode);
        startGrid(approaches[Number(e.shiftKey)]);
        return;
      }
      if (e.code === "KeyN" && map.ariaExpanded !== "true") clock.next();
      if (e.code === "KeyB" && !flight && place.rail) transit.toggle();
      if (e.code === "KeyT") look.click();
      if (e.code === "KeyI" && !flight && !pose.walking && !transit.active) {
        setMode(rig.mode === "driver" ? "chase" : "driver");
      }
      if (e.code === "KeyC") el(".camera").click();
      if (e.code === "KeyQ" && rig.rearView(true)) schedule();
      if (e.code === "KeyM") toggleMap();
      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "KeyE",
          "KeyF",
          "KeyY",
          "KeyP",
          "KeyL",
          "KeyX",
          "KeyG",
          "Space",
        ].includes(e.code) ||
        e.code.startsWith("Arrow")
      ) {
        clock.close();
        if (!transit.active) sound.activate(flight || pose);
        if (map.ariaExpanded === "true") toggleMap();
      }
    },
    { signal },
  );
  function releaseGlance() {
    rig?.rearView(false);
    schedule();
  }
  window.addEventListener(
    "keyup",
    (e) => {
      if (e.code === "KeyQ") releaseGlance();
    },
    { signal },
  );
  window.addEventListener("blur", releaseGlance, { signal });
  // a touch can grant playback at release, after the initial pointerdown.
  world.addEventListener("pointerup", (e) => {
    if (ready && e.pointerType === "touch" && e.target.closest("[data-action]") && !transit.active) {
      sound.activate(flight || pose);
    }
  }, { signal });
  world.addEventListener(
    "pointerdown",
    (e) => {
      if (!ready || e.button !== 0) return;
      if (!transit.active && !e.target.closest(".sound,.car-radio,.game-pause")) sound.activate(flight || pose);
      if (
        drag ||
        e.target.closest(
          "button,a,.car-radio,.map-tools,.garage,[role=slider],.event-picker,.series-panel,.event-result,.replay,.time-panel,.rail-ticket,.rail-switch",
        )
      )
        return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      world.setPointerCapture(e.pointerId);
      focus();
    },
    { signal },
  );
  world.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId !== drag?.id) return;
      (transit.active ? transit : rig).drag(e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
      schedule();
    },
    { signal },
  );
  world.addEventListener(
    "lostpointercapture",
    (e) => {
      if (e.pointerId === drag?.id) drag = null;
    },
    { signal },
  );
  const changes = new MutationObserver(readPose);
  changes.observe(world, { subtree: true, childList: true, characterData: true });
  const size = new ResizeObserver(resize);
  size.observe(view);

  function dispose() {
    regional?.dispose();
    roadRig?.dispose();
    places?.dispose();
    weather?.dispose();
    transit?.dispose();
    walkers?.dispose();
    raccoons?.dispose();
    const maps = new Set([scene.environment, scene.background]);
    scene.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry.dispose();
        for (const material of [obj.material].flat()) {
          for (const value of Object.values(material)) if (value?.isTexture) maps.add(value);
          material.dispose();
        }
        if (obj.isInstancedMesh) obj.dispose();
      }
      obj.shadow?.dispose();
    });
    for (const texture of maps) texture?.dispose();
    renderer?.dispose();
  }

  async function start() {
    renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(mobile ? 1.25 : 1.5, devicePixelRatio));
    // reading shader logs waits for each compile to finish. only ?debug reads them.
    renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has("debug");
    // ?debug also hands the perf checks the renderer, for renderer.info and a walk of the scene.
    if (renderer.debug.checkShaderErrors) globalThis.cityDebug = { renderer, scene, camera, T };
    governor = qualityGovernor({
      renderer,
      lighten: () => place.lighten?.() ?? false,
      onStep(step) {
        world.dataset.quality = String(step);
        renderer.shadowMap.needsUpdate = true;
        schedule();
      },
    });
    view.prepend(renderer.domElement);
    const [region, asset, maps, sky, street, cars, district, activity, footways, transitAssets, pace, gt] =
      await Promise.all([
        place.regional
          ? import("./world.js").then(({ loadWorld }) => loadWorld(signal))
          : place.flight
            ? loadRegion(signal)
            : null,
        modelLoader().loadAsync(new URL("bremner.glb", import.meta.url).href),
        textures(),
        environment("kloofendal_48d_partly_cloudy_puresky"),
        environment("urban_street_01"),
        loadCars(),
        fetch(new URL("district.json", import.meta.url), { signal }).then((response) => response.json()),
        place.surveys
          ? fetch(new URL("activity.json", import.meta.url), { signal }).then((response) => response.json())
          : { sites: [] },
        fetch(new URL("footways.json", import.meta.url), { signal }).then((response) => response.json()),
        place.rail ? transitData(signal) : null,
        place.ghosts
          ? fetch(new URL("pace.json", import.meta.url), { signal })
              .then((response) => response.json())
              .catch(() => ({}))
          : {},
        place.garage && !place.garage.includes("gt")
          ? null
          : new T.GLTFLoader().loadAsync(new URL(mobile ? "mobile/vector-gt.glb" : "vector-gt.glb", import.meta.url).href),
      ]).finally(releaseDecoder);
    if (signal.aborted) return;
    scene.background = sky;
    scene.environment = street;
    applyMaterials(asset.scene, maps, place.citySigns);
    scene.add(asset.scene);
    landmarks = place.addLandmarks?.(scene);
    if (place.flight && !place.regional) highwaySigns(scene);
    const scenery = asset.scene.getObjectByName("grass").userData;
    trees = plantTrees(scene, JSON.parse(scenery.trees), maps);
    const positions = JSON.parse(scenery.parking);
    parking = parkCars(scene, cars, positions);
    bounds = district.bounds;
    props = createProps(scene, district, parking);
    await breathe();
    if (signal.aborted) return;
    races = createRaces(view, scene, cars[0], district, {
      positions,
      pace,
      gameTime,
      focus,
      schedule,
      beep: sound.beep,
      countdown: sound.countdown,
      map: toggleMap,
      weather: () => conditions.kind,
      resetCamera() {
        roadRig.reset();
        renderer.shadowMap.needsUpdate = true;
      },
      grid(point) {
        clock.close();
        drag = null;
        sound.activate(pose);
        roadRig.reset();
        setMode("chase");
        renderer.shadowMap.needsUpdate = true;
        startGrid(point, true);
      },
      gridError() {
        label(el(".notice"), "Grid unavailable. Choose another start.");
      },
      reset: () => world.querySelector("[data-testid=restart]").click(),
    });
    await breathe();
    if (signal.aborted) return;
    drawMap = navigation(map, district, region);
    drawMap.resized = schedule;
    let resolveStreet;
    function localArrival(point) {
      resolveStreet ??= districtArrivals(district, place.regional ? [] : carriageways, place.leftHandTraffic);
      return resolveStreet(point);
    }
    const available = () =>
      !garage?.open &&
      !transit?.active &&
      !races.closedRoad &&
      !races.replay.active &&
      !races.open &&
      !pose?.room &&
      !document.querySelector("dialog[open]");
    function resetTravel() {
      if (map.ariaExpanded === "true") toggleMap(false);
      clock.close();
      races.suspend();
      races.navigate(null, "");
      roadRig.reset();
      groundView = driveMode = "chase";
      roadRig.setMode(driveMode);
      renderer.shadowMap.needsUpdate = true;
    }
    roadRig = rig = createCameraRig(scene, camera, cars, district, parking, gt?.scene, renderer, view);
    const hostedToronto = hosted && place.key === "toronto-drive";
    if (hostedToronto) {
      const number = document.querySelector('meta[name="six-driver-number"]')?.content;
      if (number) roadRig.setDriverNumber(Number(number));
    }
    if (place.flight) {
      if (place.regional) {
        airfield = () => {};
        regional = await region.mount({
          scene,
          view,
          signal,
          district,
          camera,
          cars,
          conditions,
          focus,
          schedule,
          read: () => ({ pose, flight }),
          available,
          localArrival,
          reset: resetTravel,
          onOpen() {
            if (map.ariaExpanded === "true") toggleMap(false);
          },
        });
      } else {
        airfield = createAirfield(scene, { ...district, region }, maps, region.airports);
        airTraffic = createAirTraffic(scene, region.airports);
      }
      liveAir = createLiveAir(scene, signal, conditions.notify);
      instruments.setAirports(region.airports);
    }
    function teleport(destination) {
      if (!available()) return;
      regional?.clearRoute();
      resetTravel();
      pendingArrival = destination;
      setTimeout(() => {
        if (signal.aborted || pendingArrival !== destination) return;
        pendingArrival = null;
        schedule();
        const notice = el(".notice");
        const message = destination.departure ? "Departure unavailable." : "Road blocked. Pick another spot.";
        label(notice, message);
        setTimeout(() => {
          if (notice.textContent === message) label(notice, "");
        }, 3000);
      }, 1200);
      const { departure, x, z, heading, highway } = destination;
      if (departure) journey(departure);
      else journey("drive", x, z, heading, ...(highway ? [highway] : []));
      focus();
      schedule();
    }
    drawMap.explorer = mapExplorer(view, map, {
      signal,
      schedule,
      available,
      bounds,
      region: regional?.map,
      localArrival,
      position: () => flight || pose,
      location: drawMap.location,
      select: (course) => races.board.select(course),
      route(point, name) {
        if (!available() || flight) return;
        toggleMap(false);
        regional?.clearRoute();
        if (regional?.outside(point)) {
          races.navigate(null, "");
          regional.navigate({ ...point, name }, point);
        } else races.navigate([point.x, point.z], name);
      },
      teleport,
    });
    await breathe();
    if (signal.aborted) return;
    walkers = createPedestrians(
      scene, district, renderer, crowdActivity(activity.sites), footways,
      streetClearance(district, { parking, radius: 0.28 }),
    );
    // a city may add its own crowd around the shared walkers.
    walkers = place.createCrowd?.(walkers, { scene, district, footways, view }) ?? walkers;
    transit = cityTransit(view, scene, renderer, cars, district, transitAssets, {
      signal,
      focus,
      schedule,
      clock,
      sound,
      rig: roadRig,
      home() {
        if (map.ariaExpanded === "true") toggleMap();
        races.suspend();
        drag = null;
        driveMode = "chase";
      },
    });
    if (place.key === "toronto-drive") {
      const height = surfaceHeight(scene);
      wildlife = raccoonLife(district, footways, (x, z) => Math.max(0.01, height(x, z)),
        streetClearance(district, { parking, radius: 0.24 }));
      raccoons = createRaccoons(scene);
    }
    await breathe();
    if (signal.aborted) return;
    lighting = createTime(scene, renderer, sky, street, district);
    weather = createWeather(scene, renderer, district);
    places = createPlaces(view, scene, camera, cars, {
      signal,
      focus,
      schedule,
      map: toggleMap,
      clock,
      races,
      rig: roadRig,
      sound,
      lighting,
      weather,
      conditions,
      maps,
      airfield,
    });
    garage = createGarage(view, {
      signal,
      focus,
      schedule,
      clock,
      races,
      setMode,
      read: () => pose,
      rig: roadRig,
      closeMap: () => toggleMap(false),
    });
    // the contract can publish its first pose while the vehicle assets are still loading.
    if (pose) Object.assign(pose, garage.selection);
    // a city may add its own gameplay: dhaka's fares, wallet, floods and closures.
    Promise.resolve(place.gameplay?.({ view, scene, district, races, signal, schedule, focus })).then((g) => {
      if (!g || signal.aborted) return g?.dispose?.();
      gameplay = g;
      signal.addEventListener("abort", () => g.dispose?.(), { once: true });
      schedule();
    });
    if (hostedToronto && new URLSearchParams(location.search).get("online") === "1") {
      const style = document.createElement("link");
      style.rel = "stylesheet";
      style.href = "/online.css";
      view.append(style);
      const { sixOnline } = await import("/online.js");
      if (signal.aborted) return;
      online = sixOnline({
        scene, camera, renderer, cars, gt: gt.scene, view, signal, schedule,
        suggestPaint: garage.suggestPaint, setDriverNumber: roadRig.setDriverNumber,
      });
    } else if (place.online) {
      // an edition may offer opt-in online play. it installs its relay through
      // attach only while the player is online, so solo play is unchanged.
      place.online({
        scene, camera, renderer, cars, gt: gt?.scene, view, signal, schedule,
        suggestPaint: garage.suggestPaint,
        attach(relay) {
          online = relay;
          schedule();
        },
      });
    }
    await uploadTextures(renderer, scene, signal);
    // build every shader the loaded city needs while the loading card is up,
    // in parallel where the driver allows, so the first drive doesn't stall.
    await renderer.compileAsync(scene, camera).catch(() => {});
    if (signal.aborted) return;
    resize();
    readPose();
    ready = true;
    controllers(world, view, {
      signal,
      focus,
      read: () => ({ pose, flight }),
      updateHints() {
        if (flight) instruments(flight);
      },
      activate() {
        clock.close();
        if (!transit.active) sound.activate(flight || pose);
      },
      move(dx, dy) {
        (transit.active ? transit : rig).drag(dx, dy);
        schedule();
      },
      glance(held) {
        rig.rearView(held);
        schedule();
      },
    });
    conditions.start();
    readFlight();
    if (arrival) {
      const destination = arrival.road ? localArrival(arrival.road) : arrival;
      if (destination) initialTrip = () => teleport(destination);
    }
    // startup observers may already have queued the first frame.
    schedule();
  }
  start().catch((error) => {
    if (signal.aborted) return;
    console.error(error);
    ready = false;
    status.textContent = place.city + " couldn’t load. Check WebGL and the local scene files.";
    const retry = document.createElement("button");
    retry.textContent = "Reload";
    retry.onclick = () => location.reload();
    status.append(retry);
  });
  return () => {
    ready = false;
    events.abort();
    size.disconnect();
    changes.disconnect();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    dispose();
    view.remove();
  };
}

let current, unmount;
function sync() {
  const world = document.querySelector("[data-testid=world]");
  if (world === current) return;
  unmount?.();
  current = world;
  unmount = world ? mount(world) : undefined;
}
new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
sync();
