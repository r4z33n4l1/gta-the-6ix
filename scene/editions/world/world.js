import { place } from "./location.js";
import { activityAt } from "./activity-profile.js";
import { createRoadLife } from "./road-life.js";
import { createTerrain, terrainHeight as height } from "./terrain.js";
import { roadIndex, createRoads } from "./roads.js";
import { createAirports } from "./airports.js";
import { createTransitLines } from "./transit-lines.js";
import { createMapLayer } from "./map-layer.js";
import { driveArrival, pinArrival } from "./arrival.js";
import { createAtlas } from "./atlas.js";
import { journey } from "./drive-controls.js";
import { createStreetLights } from "./street-lights.js";
import { createAerialLights } from "./aerial-lights.js";
import { flightSurvey } from "./lamp-layout.js";
import { sunlight } from "./time.js";

async function get(name, signal) {
  const response = await fetch(new URL(name, import.meta.url), { signal });
  if (!response.ok) throw Error("Missing regional asset " + name);
  return response;
}

async function survey(signal) {
  const bytes = await (await get("world.json.gz", signal)).blob();
  const magic = new Uint8Array(await bytes.slice(0, 2).arrayBuffer());
  const json =
    magic[0] === 31 && magic[1] === 139
      ? new Response(bytes.stream().pipeThrough(new DecompressionStream("gzip")))
      : new Response(bytes);
  return json.json();
}

export async function loadWorld(signal) {
  const [data, profile] = await Promise.all([
    survey(signal),
    get("region-profile.json", signal).then((r) => r.json()),
  ]);
  Object.assign(data, profile);
  data.leftHandTraffic = place.leftHandTraffic;
  place.activityAt = activityAt;
  let index = 0;
  const airports = data.airports.map((site, i) => {
    site.gate = profile.gates[i];
    site.first = index;
    index += site.runways.length;
    return {
      code: site.id,
      name: site.name,
      runways: site.runways.map(([a, b, x, z, u, v, width]) => ({
        name: a + "/" + b,
        points: [
          [x, z],
          [u, v],
        ],
        width,
        code: site.id,
      })),
    };
  });
  const runways = airports.flatMap((site) => site.runways);
  async function mount(context) {
    const { scene, view, signal, focus, schedule, reset, available } = context;
    const terrain = await createTerrain(scene, profile);
    const roads = roadIndex(data, height);
    const highways = await place.highways?.({ scene, data, height, roads, signal });
    roads.highways = highways;
    const neighborhoods = await place.neighborhoods?.({ scene, data, height, roads, schedule });
    roads.neighborhoods = neighborhoods;
    const landscape = createRoads(scene, data, height, roads);
    // a city's own dressing of the regional streets and roofs near the camera.
    const dressing = await place.regionalDressing?.({ scene, data, height, roads });
    const streetLights = createStreetLights({ scene, data, roads, height, asphalt: landscape.asphalt });
    const aerial = createAerialLights(scene, (register) => flightSurvey(data, roads, height, register));
    const travel = (mode, ...args) => {
      reset();
      if (mode === "cruise") {
        const [x, z, bearing] = args;
        let floor = height(x, z);
        for (let distance = 250; distance <= 4200; distance += 250) {
          floor = Math.max(floor, height(x + Math.sin(bearing) * distance, z - Math.cos(bearing) * distance));
        }
        args[3] = Math.max(args[3], floor + 1120);
      }
      journey(mode, ...args);
      focus();
      schedule();
    };
    const drawBase = createMapLayer(data, roads, terrain.image);
    const pickRoad = (p) => (roads.gap(p.x, p.z) < 0 ? context.localArrival(p) : pinArrival(data, roads, p));
    // a city may draw its own layer (transit, say) over the atlas base.
    const atlasBase = place.mapOverlay
      ? (ctx, view) => {
          drawBase(ctx, view);
          place.mapOverlay(ctx, view);
        }
      : drawBase;
    const options = {
      drawBase: atlasBase,
      pickRoad,
      ...context,
      data,
      height,
      travel,
      nearest: roads.nearest,
      cityKey: place.key,
      arrival: (p) => highways?.arrival?.(p) ?? driveArrival(data, roads, p),
      image: terrain.image,
      onRoute: landscape.onRoute,
    };
    const life = createRoadLife({ ...options, roads });
    const fields = createAirports(options);
    const atlas = createAtlas(options);
    const transit = createTransitLines({
      ...options,
      available: () => !view.classList.contains("event-map") && available(),
    });
    const boarding = terminal(options);
    const inset = miniMap(view, data, terrain.image, roads);
    const outside = (p) => p && !p.room && roads.gap(p.x, p.z) >= 0;
    const credit = view.querySelector('a[href*="openstreetmap"]');
    credit.href = new URL("map-sources.txt", import.meta.url).href;
    credit.textContent = "© OpenStreetMap contributors · Imagery & sources";
    return {
      runways,
      outside,
      toggle: atlas.toggle,
      map: { drawBase, pickRoad, bounds: data.bounds, places: data.places, route: atlas.route },
      clearRoute: atlas.clear,
      navigate: atlas.navigate,
      position: roads.position,
      update(pose, dt, hour, flight, liveCount) {
        const p = flight || pose;
        const away = Boolean(flight || outside(pose));
        if (view.dataset.regional !== String(away)) view.dataset.regional = String(away);
        life(pose, dt, hour, flight, activityAt(hour));
        context.conditions.observe(p, data.places);
        fields(pose, dt, hour, flight, liveCount);
        if (!pose.room) {
          landscape.update(p, flight, context.conditions.kind);
          highways?.update?.(p, flight, context.conditions.kind, hour);
          neighborhoods?.update(p, flight, hour);
          dressing?.update(p, flight);
        }
        atlas(pose, dt, hour, flight);
        transit(pose, dt, hour, flight);
        boarding(pose, flight, available());
        if (flight || outside(pose)) inset(p, Boolean(flight), dt);
        terrain.group.visible = !!flight || !pose.tunnel;
      },
      light(camera, hour, flight) {
        const { day, lights } = sunlight(hour);
        terrain.update(camera, 0.012 + 0.988 * day);
        landscape.windows.value = lights;
        streetLights.update(camera, lights);
        aerial.update(flight, lights);
      },
      dispose() {
        dressing?.dispose();
        neighborhoods?.dispose();
        highways?.dispose?.();
        streetLights.dispose();
        aerial.dispose();
        terrain.dispose();
      },
    };
  }
  return { airports, mount };
}

function terminal({ view, signal, data, travel }) {
  const button = document.createElement("button");
  button.className = "boarding";
  button.hidden = true;
  view.append(button);
  let action;
  button.addEventListener("click", () => action?.(), { signal });
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.code === "KeyJ" && !e.repeat && action) {
        e.preventDefault();
        e.stopImmediatePropagation();
        action();
      }
    },
    { capture: true, signal },
  );
  return (pose, flight, enabled) => {
    let label = "";
    action = null;
    if (enabled && !flight && Math.abs(pose.speed) < 1.5)
      for (const site of data.airports) {
        const [gx, gz] = site.gate,
          [x, z] = site.access;
        const [, , a, b, c, d] = site.runways[0];
        const h = Math.atan2(c - a, b - d);
        if (Math.hypot(pose.x - x, pose.z - z) < 130) {
          label = site.id + " · Gate shuttle";
          action = () => travel("walk", gx - 16 * Math.cos(h), gz - 16 * Math.sin(h), h + Math.PI / 2);
        } else if (Math.hypot(pose.x - gx, pose.z - gz) < 32) {
          label = site.id + " · Board aircraft";
          action = () => travel("taxi", site.first, 1);
        }
      }
    if (enabled && flight?.state === 0) {
      const site = data.airports.find((s) => s.first === flight.runway);
      if (site && Math.hypot(flight.x - site.gate[0], flight.z - site.gate[1]) < 30) {
        label = site.id + " · Line up";
        action = () => travel("fly", flight.runway, Number(flight.jet));
      }
    }
    if (button.hidden === !!label) button.hidden = !label;
    if (label && button.textContent !== "J  " + label) button.textContent = "J  " + label;
  };
}
function runwayCode(data, index) {
  return data.airports.find((s) => index >= s.first && index < s.first + s.runways.length)?.id;
}

function miniMap(view, data, image, roads) {
  const canvas = view.querySelector(".atlas canvas"),
    label = view.querySelector(".atlas .street");
  const c = canvas.getContext("2d"),
    [n, e, s, w] = data.imageBounds;
  let clock = 1;
  return (p, air, dt) => {
    clock += dt;
    if (clock < 0.09) return;
    clock = 0;
    const width = canvas.clientWidth || 188,
      height = canvas.clientHeight || 125;
    if (canvas.width !== width * 2 || canvas.height !== height * 2) {
      canvas.width = width * 2;
      canvas.height = height * 2;
    }
    const scale = width / (air ? Math.max(9600, 7 * p.y) : 700);
    const x = (z) => width / 2 + (p.z - z) * scale,
      y = (x) => height / 2 + (x - p.x) * scale;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.fillStyle = "#112335";
    c.fillRect(0, 0, width, height);
    c.drawImage(image, x(w), y(n), (w - e) * scale, (s - n) * scale);
    c.fillStyle = "#0b1b2db3";
    c.fillRect(0, 0, width, height);
    c.strokeStyle = "#a8c3d2";
    c.lineWidth = 1.5;
    if (!air) {
      const i = Math.floor(p.x / 560),
        j = Math.floor(p.z / 560);
      c.beginPath();
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++) {
          const refs = roads.chunks.get(a * 4096 + b)?.refs;
          if (!refs) continue;
          for (let l = 0; l < refs.length; l += 2) {
            const k = refs[l + 1],
              line = data.roads[refs[l]][4];
            c.moveTo(x(line[k + 1]), y(line[k]));
            c.lineTo(x(line[k + 3]), y(line[k + 2]));
          }
        }
      c.stroke();
    }
    c.fillStyle = "#fff";
    c.font = "bold 11px system-ui";
    for (const site of data.airports) {
      c.fillText(site.id, x(site.access[1]), y(site.access[0]));
      c.strokeStyle = "#ffd082";
      c.lineWidth = 3;
      for (const [, , a, b, u, v] of site.runways) {
        c.beginPath();
        c.moveTo(x(b), y(a));
        c.lineTo(x(v), y(u));
        c.stroke();
      }
    }
    c.translate(width / 2, height / 2);
    c.rotate(p.heading);
    c.beginPath();
    c.moveTo(10, 0);
    c.lineTo(-7, 6);
    c.lineTo(-4, 0);
    c.lineTo(-7, -6);
    c.closePath();
    c.fillStyle = "#6ff7dc";
    c.fill();
    c.lineWidth = 1.3;
    c.strokeStyle = "#123";
    c.stroke();
    const text = air
      ? runwayCode(data, p.runway) + " · " + Math.max(0, Math.round(p.y - heightAt(p))) + " m AGL"
      : p.street;
    if (label.textContent !== text) label.textContent = text;
  };
}
const heightAt = (p) => height(p.x, p.z);
