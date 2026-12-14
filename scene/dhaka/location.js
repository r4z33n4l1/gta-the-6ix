import * as courses from "./courses.js";
import { setupHud } from "./hud.js";
import { citySigns } from "./signs.js";
import { createFleet } from "./fleet.js";
import { addLandmarks } from "./landmarks.js";
import { drawNumberPlate } from "./number-plate.js";
import { MAX, density, densityControl, trafficTarget } from "./density.js";
import { street } from "./street.js";
import { createCrowd } from "./crowd.js";
import { drawTransitLayer } from "./transit-map.js";
import { clearsTransit } from "./transit-clearance.js";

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
  tower: [-1280, 185, 42],
  towerName: "Gulshan Avenue",
  terrace: {
    name: "Gulshan 1",
    road: "GULSHAN AVENUE",
    roof: [12, 77.32, 80],
    pitch: -0.15,
    accent: "#08665c",
  },
  garage: ["sedan", "trail"],
  // start links (?start=id): a ride on mrt line 6, a dhaka chaka bus, the water
  // taxi toward the gulshan link bridge, or the banani ramp up the expressway.
  starts: [
    { id: "mrt", x: 3263.6, z: 2462.3, heading: 1.876, station: "metro:Karwan Bazar" },
    { id: "bus", x: -27.9, z: 27.8, heading: -1.515, station: "bus:Dhaka Chaka" },
    { id: "boat", x: 884.7, z: 115.8, heading: -0.192, station: "water:police-plaza" },
    { id: "expressway", x: -1122.65, z: 1662.35, heading: 1.3765 },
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
  addLandmarks,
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
  // the expressway, mrt line 6 and the bus routes on the m map and the atlas.
  mapOverlay: drawTransitLayer,
  // regional building boxes that would stand on the metro or the expressway.
  customBuilding: clearsTransit,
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

// the elevated expressway's decks are mounted with the regional world. line 6
// is drawn and ridden by rides.js, so the regional placeholder service and its
// boxy viaduct stand down.
place.highways = async (context) => {
  const { data } = context;
  data.transit = (data.transit ?? []).filter(([name]) => !/Line 6/i.test(name));
  data.elevated = [];
  return (await import("./expressway.js")).expressway(context);
};
