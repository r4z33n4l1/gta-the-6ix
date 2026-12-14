import * as courses from "./courses.js";
import { setupHud } from "./hud.js";
import { citySigns } from "./signs.js";
import { createFleet } from "./fleet.js";
import { addLandmarks, sites } from "./landmarks.js";
import { addStores, storeAt } from "./stores.js";
import { drawNumberPlate } from "./number-plate.js";
import { MAX, density, densityControl, trafficTarget } from "./density.js";
import { street } from "./street.js";
import { createCrowd } from "./crowd.js";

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
  garage: ["sedan", "trail"],
  // ?start=<id> spawns on a shopping street, for screenshots of the real store signs.
  starts: [
    { id: "gulshan-avenue", road: { x: -150, z: -5 } },
    { id: "banani-11", road: { x: -1159, z: 1374.4 } },
    { id: "kemal-ataturk", road: { x: -1502, z: 1396 } },
    { id: "gulshan-2-circle", x: -1460, z: 205, heading: 3.0 },
    { id: "kawran-bazar", x: 3200, z: 2452, heading: 1.223 },
  ],
  leftHandTraffic: true,
  taxis: false,
  phone: false,
  flight: true,
  regional: true,
  rail: false,
  surveys: false,
  ghosts: false,
  citySigns,
  setupHud,
  addLandmarks(scene) {
    addLandmarks(scene);
    // real shop, bank and building names on the walls, from stores.json.
    addStores(scene);
  },
  // road-life leaves its generic shopfront off a wall that carries a real one.
  storeAt,
  createFleet,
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
  // opt-in online play with a guest name. nothing connects until the player joins,
  // and a build without the relay (the local 127.0.0.1 server) says so and stays solo.
  online(context) {
    import("./dhaka-online.js").then(module => module.mountOnline(context), () => {});
  },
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
