import { expect, test } from "bun:test";
import { cityEvents } from "../../deck/events.js";
import { rivalField } from "../../deck/rival-drivers.js";
import { distance, makeCourses, shortName } from "../../deck/routes.js";
import { destination, entries, heading, landmarks, start, streets, trials } from "./courses.js";

// the core game rectangle, in metres south (x) and west (z) of gulshan 1 circle.
const [north, west, south, east] = [-2900, -1950, 1550, 1750];
const latitude = (x) => 23.7806 - x / 111100;
const longitude = (z) => 90.4168 - z / 101900;
const within = ([x, z]) => x > north && x < south && z > west && z < east;

// run against the built collision map, the collected survey, or a survey named by DHAKA_SURVEY.
const output = process.env.DHAKA_OUTPUT;
const source = process.env.DHAKA_SURVEY || new URL("./dhaka.json", import.meta.url).pathname;
const survey = output || !(await Bun.file(source).exists()) ? null : await Bun.file(source).json();
const district = output
  ? await Bun.file(`${output}/deck/district.json`).json()
  : survey && {
      // switch the survey's east axis to the game's west axis.
      roads: survey.roads.map(({ name, one, width, points }) => ({
        name,
        one,
        width,
        points: points.map(([x, y]) => [x, -y]),
      })),
    };
const missing = !district;
const built = district && makeCourses(district.roads, trials);
const events = built && cityEvents(built.directions, entries);
const races = events?.filter((c) => c.type === "race");

function inside(route) {
  expect(route).toBeTruthy();
  expect(route.points.every(within)).toBe(true);
}

test("the grid and the default drive sit on real gulshan and banani streets", () => {
  // gulshan 1 circle, then road 11 between banani's blocks, from openstreetmap.
  expect(latitude(start[0])).toBeCloseTo(23.7811, 3);
  expect(longitude(start[1])).toBeCloseTo(90.4166, 3);
  expect(latitude(destination[0])).toBeCloseTo(23.7904, 3);
  expect(longitude(destination[1])).toBeCloseTo(90.4076, 3);
  // up gulshan avenue: north, leaning a little west toward gulshan 2 and banani.
  expect(heading).toBeGreaterThan(-Math.PI / 2);
  expect(heading).toBeLessThan(-1.4);
  for (const [x, z] of landmarks) expect(within([x, z])).toBe(true);
  for (const [, , points] of trials) expect(points.every(within)).toBe(true);
  for (const { points } of entries) expect(points.every(within)).toBe(true);
});

test("the catalogue has three trials and sixteen local events", () => {
  expect(trials.map(([id]) => id)).toEqual(["eaton", "quay", "circuit"]);
  expect(entries).toHaveLength(16);
  expect(new Set(entries.map((c) => c.id)).size).toBe(16);
  expect(entries.filter((c) => !c.type)).toHaveLength(9);
  expect(entries.filter((c) => c.unlock).map((c) => c.unlock)).toEqual([8]);
  expect(entries.filter((c) => c.laps === 2)).toHaveLength(1);
  for (const c of entries) {
    expect(c.brief.length).toBeGreaterThan(40);
    if (c.limit) expect(c.limit).toBeGreaterThan(60);
    if (c.type === "speed") expect(c.target).toBeLessThan(155);
  }
  const shuttle = entries.find((c) => c.type === "shuttle");
  expect(shuttle.points).toHaveLength(4);
  const names = landmarks.map(([, , name]) => name);
  for (const lake of ["Banani Lake", "Gulshan Lake", "Hatirjheel"]) expect(names).toContain(lake);
});

test.skipIf(missing)("the solo runs leave gulshan 1 up gulshan avenue on connected streets", () => {
  const { courses } = built;
  for (const { route } of courses) {
    inside(route);
    expect(distance(route.at(0), start)).toBeLessThan(0.1);
    expect(route.heading(0)).toBeCloseTo(heading, 4);
  }
  expect(distance(courses[0].route.points.at(-1), destination)).toBeLessThan(0.1);
  expect(courses[1].route.turns).toHaveLength(0);
  expect(courses[2].route.points.at(-1)).toEqual(courses[2].route.at(0));
});

test.skipIf(missing)("the map labels match real roads and each landmark can be reached in both directions", () => {
  const { directions } = built;
  const names = new Set(district.roads.map((road) => shortName(road.name)));
  for (const name of streets) expect(names.has(name)).toBe(true);
  for (const [x, z] of landmarks) {
    const route = directions(start, [x, z]);
    inside(route);
    expect(distance(route.points.at(-1), [x, z])).toBeLessThan(5);
    inside(directions([x, z], start));
  }
});

test.skipIf(missing)("all event grids and finishes connect to gulshan 1 with no forced u-turns", () => {
  const { directions } = built;
  expect(events).toHaveLength(16);
  expect(races).toHaveLength(9);
  expect(new Set(events.map((c) => c.route.at(0).join())).size).toBe(events.length);
  for (const { route } of events) {
    inside(route);
    if (distance(start, route.at(0)) > 1) inside(directions(start, route.at(0)));
    inside(directions(route.points.at(-1), start));
    expect(route.turns.every((turn) => Math.abs(turn.bend) < 2)).toBe(true);
    expect(route.turns[0]?.m ?? route.length).toBeGreaterThan(40);
  }
  const circuit = races.find((c) => c.laps === 2).route;
  expect(distance(circuit.at(0), circuit.at(circuit.length / 2))).toBeLessThan(0.1);
  expect(circuit.points.at(-1)).toEqual(circuit.at(0));
  const shuttle = events.find((c) => c.type === "shuttle");
  expect(shuttle.route.gates.filter((m) => shuttle.stops.includes(m))).toEqual(shuttle.stops);
  expect(shuttle.stops).toHaveLength(2);
});

test.skipIf(missing)("the gameplay races run on the named dhaka streets", () => {
  const byId = Object.fromEntries(races.map((c) => [c.id, c]));
  const streetsOf = (id) => new Set(byId[id].route.turns.map((t) => t.name));
  // gulshan avenue to kamal ataturk, airport road north, and a closed lap of the lake.
  expect(streetsOf("gulbanani").has("Kamal Ataturk Ave")).toBe(true);
  expect(byId.airport.route.turns).toHaveLength(0);
  expect(byId.airport.route.length).toBeGreaterThan(1700);
  expect(streetsOf("jheelloop").has("Gulshan Badda Link Road")).toBe(true);
  const loop = byId.jheelloop.route;
  expect(distance(loop.points.at(-1), loop.at(0))).toBeLessThan(0.1);
  expect(loop.length).toBeGreaterThan(3500);
});

test.skipIf(missing)("all three rivals can finish every dhaka race even in snow", () => {
  for (const course of races) {
    const field = rivalField(course, district);
    const { rivals } = field.update(course.grid, 480 * 60, 0, "racing", "snow");
    expect(rivals).toHaveLength(3);
    for (const car of rivals) expect(car.finishTicks).toBeGreaterThan(0);
  }
});
