import * as courses from "./courses.js";
import { setupHud } from "./hud.js";
import { mountTelemetry } from "./telemetry.js";
import { citySigns } from "./signs.js";
import { createFleet } from "./fleet.js";
import { addLandmarks, roadDeckAt, sites } from "./landmarks.js";
import { GROUND, addFacades, facadeMaterial, facadeMaterials } from "./facades.js";
import { addStores, storeAt } from "./stores.js";
import { addStreetscape } from "./streetscape.js";
import { regionalCladding } from "./regional.js";
import { drawNumberPlate } from "./number-plate.js";
import { MAX, density, densityControl, trafficTarget } from "./density.js";
import { street } from "./street.js";
import { createCrowd } from "./crowd.js";
import { playerModels, playerVehicles } from "./player-vehicles.js";
import { drawTransitLayer } from "./transit-map.js";
import { clearsTransit } from "./transit-clearance.js";

// t looks at the parliament from anywhere, as the cn tower is in toronto. the
// tip is the lantern over the hall; the far skyline copy keeps it on screen.
const icon = sites.find((site) => site.id === "parliament");

export const place = {
  ...courses,
  key: "dhaka-drive",
  title: "GTA: The Dhaka",
  city: "Dhaka",
  district: "Gulshan 1",
  plate: "DHAKA METRO",
  prefixes: ["GA", "KHA", "CHA", "GHA", "KA", "HA", "BA", "LA"],
  slogan: "BANGLADESH",
  latitude: 23.7806,
  longitude: 90.4168,
  timeZone: "Asia/Dhaka",
  utcOffset: 6,
  dawnHour: 5.25,
  sunsetHour: 18.6,
  startHour: 17.6,
  routeLabel: courses.destinationName,
  intro: [-0.045, 0.025],
  tower: [icon.x, icon.z, 50],
  towerName: "Parliament",
  terrace: {
    // the sky terrace keeps its view up gulshan avenue.
    lookAt: [-1280, 185],
    name: "Gulshan 1",
    road: "GULSHAN AVENUE",
    roof: [12, 77.32, 80],
    pitch: -0.15,
    accent: "#08665c",
  },
  // the cng and the pedal rickshaw join the garage with their own handling.
  garage: ["sedan", "trail", "cng", "rickshaw"],
  vehicles: playerVehicles,
  playerModels,
  // fares, the taka wallet, floods and closures. loaded on demand, since it
  // needs the street graph, which itself reads this place.
  gameplay(context) {
    return import("./gameplay.js").then((module) => module.mountGameplay(context));
  },
  // ?start=<id>: shopping streets for screenshots of the real store signs, and
  // rides: mrt line 6, a dhaka chaka bus, the water taxi toward the gulshan link
  // bridge, or the banani ramp up the expressway.
  starts: [
    { id: "gulshan-avenue", road: { x: -150, z: -5 } },
    { id: "banani-11", road: { x: -1159, z: 1374.4 } },
    { id: "kemal-ataturk", road: { x: -1502, z: 1396 } },
    { id: "gulshan-2-circle", x: -1460, z: 205, heading: 3.0 },
    { id: "kawran-bazar", x: 3200, z: 2452, heading: 1.223 },
    { id: "mrt", x: 3263.6, z: 2462.3, heading: 1.876, station: "metro:Karwan Bazar" },
    { id: "bus", x: -27.9, z: 27.8, heading: -1.515, station: "bus:Dhaka Chaka" },
    { id: "boat", x: 884.7, z: 115.8, heading: -0.192, station: "water:police-plaza" },
    // the police plaza ghat's majhi, to hire a noka (noka.js).
    { id: "noka", x: 884.7, z: 115.8, heading: -0.192, station: "noka:plaza" },
    { id: "expressway", x: -1122.65, z: 1662.35, heading: 1.3765 },
    // the street approach to each raised hatirjheel road deck.
    { id: "modhubag-bridge", x: 2254.2, z: 672.6, heading: -2.6332 },
    { id: "gulshan-link-bridge", x: 1513, z: 308.1, heading: -2.2947 },
    { id: "link-road-bridge", x: 854.2, z: -13.8, heading: -0.1685 },
    { id: "plaza-road-bridge", x: 870.9, z: -168.7, heading: -2.5978 },
  ],
  leftHandTraffic: true,
  // dhaka's air: a warm, dusty haze by day, a golden one at sunset and a dark,
  // sodium-tinted smog at night, thick enough to soften the distance without
  // washing the street out.
  air: { day: 0xd3cdbd, dusk: 0xe7a273, night: 0x2a2433, sun: 0xff7a30, density: 0.00142, exposure: 1.06 },
  // the facade kit's footpaths catch the street lamps' pools at night.
  streetSurfaces: GROUND,
  // street rows and the canopy fill plant thousands of trees: batch them in 224 m cells.
  treeCell: 224,
  // poles (0.2 m), trees (0.22 m), guard rails and median spines (up to 1 m) stand
  // low or thin: the chase camera passes them; buildings and walls still block it.
  cameraObstacleMin: 1.25,
  // lawns and median beds keep 45% of their colour, half greyed, at full night.
  nightGrass: 0.45,
  taxis: false,
  phone: false,
  flight: true,
  regional: true,
  rail: false,
  surveys: false,
  ghosts: false,
  // the gulshan and banani facade kit's materials sit beside the signs'.
  citySigns(settings) {
    facadeMaterials(settings);
    return citySigns(settings);
  },
  setupHud,
  addLandmarks(scene) {
    // the landmark models' glass and office walls use the facade kit's surfaces.
    const landmarks = addLandmarks(scene, { facadeMaterial });
    const facades = addFacades(scene);
    // real shop, bank and building names, on the facade kit's fascia bands in the hifi box.
    addStores(scene);
    // median fences, guard rails, bollards, police boxes, shrubs and overbridges.
    const streetscape = addStreetscape(scene);
    return {
      ...landmarks,
      facades,
      streetscape,
      update(lights) {
        landmarks.update(lights);
        facades.update(lights);
      },
      dispose() {
        landmarks.dispose();
        facades.dispose();
        streetscape.dispose();
      },
    };
  },
  // road-life leaves its generic shopfront off a wall that carries a real one.
  storeAt,
  createFleet,
  // street traffic drives over the humped hatirjheel road decks.
  roadDeck: roadDeckAt,
  // street vehicles are sized for the busiest density; the setting and the
  // hour pick how many of them are on the road.
  streetCapacity: MAX.vehicles,
  trafficTarget(capacity, demand) {
    street.demand = demand;
    return trafficTarget(capacity, demand);
  },
  // footpath crowds, crossers, stalls and rickshaw ranks beside the walkers.
  createCrowd(walkers, context) {
    return createCrowd(walkers, { ...context, activity: (hour) => place.activityAt?.(hour) });
  },
  // street density: low, normal or dhaka, in the pause menu.
  pauseSettings: densityControl,
  // when frames run long, the governor in quality.js thins the streets a level
  // for this session (dhaka to normal to low) without touching the setting.
  lighten: () => density.lighten(),
  drawNumberPlate,
  // the expressway, mrt line 6 and the bus routes on the m map and the atlas.
  mapOverlay: drawTransitLayer,
  // regional building boxes that would stand on the metro or the expressway.
  customBuilding: clearsTransit,
  // the regional boxes wear the facade kit's canvases; near the camera their roofs
  // carry tanks and stair huts and the streets their poles and cable bundles.
  regionalCladding,
  regionalDressing: (context) => import("./regional.js").then((module) => module.regionalDressing(context)),
  // opt-in online play with a guest name. nothing connects until the player joins,
  // and a build without the relay (the local 127.0.0.1 server) says so and stays solo.
  online(context) {
    import("./dhaka-online.js").then(module => module.mountOnline(context), () => {});
  },
  // anonymous session health on the hosted site only (see telemetry.js for what
  // is sent and the opt-outs). loopback and opted-out pages send nothing.
  telemetry: mountTelemetry,
  banner(ctx, width, height) {
    ctx.fillStyle = "#005848";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#f04b46";
    ctx.beginPath();
    ctx.arc(width / 2, 78, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(107, 244);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = "#fff6d8";
    ctx.font = "bold 76px 'Dhaka Bangla', sans-serif";
    ctx.fillText("ঢাকা", 0, 0, 195);
  },
};

// the elevated expressway's decks are mounted with the regional world. line 6
// is drawn and ridden by rides.js, so the regional placeholder service and its
// boxy viaduct stand down.
place.highways = async (context) => {
  const { data } = context;
  data.transit = (data.transit ?? []).filter(([name]) => !/Line 6/i.test(name));
  data.elevated = [];
  return (await import("./expressway.js")).expressway(context);
};
