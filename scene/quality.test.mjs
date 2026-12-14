import { expect, test } from "bun:test";
import { qualityGovernor } from "../deck/quality.js";

function rig({ lighter = 2 } = {}) {
  let ratio = 1.5,
    left = lighter;
  const steps = [];
  const governor = qualityGovernor({
    renderer: { getPixelRatio: () => ratio, setPixelRatio: (value) => (ratio = value) },
    lighten: () => left-- > 0,
    onStep: (step) => steps.push(step),
  });
  let time = 1000;
  const run = (ms, interval) => {
    for (const end = time + ms; time < end; ) governor.frame((time += interval));
  };
  return { governor, run, steps, ratio: () => ratio, lightened: () => lighter - Math.max(0, left) };
}

test("a machine holding 60 frames per second keeps full quality", () => {
  const { governor, run, ratio } = rig();
  run(60000, 1000 / 60);
  expect(governor.step).toBe(0);
  expect(ratio()).toBe(1.5);
});

test("one long frame, idle gaps and pauses never lower quality", () => {
  const { governor, run } = rig();
  run(5000, 1000 / 60);
  run(200, 200);
  run(1000, 1000 / 60);
  run(1500, 500);
  run(1000, 1000 / 60);
  expect(governor.step).toBe(0);
});

test("sustained slow frames lower pixels, then the street, then pixels again", () => {
  const { governor, run, ratio, steps, lightened } = rig();
  run(3000 + 2100, 30);
  expect(governor.step).toBe(1);
  expect(ratio()).toBe(1);
  run(5100, 30);
  expect(lightened()).toBe(1);
  run(5100, 30);
  expect(lightened()).toBe(2);
  run(5100, 30);
  expect(ratio()).toBe(0.8);
  expect(steps).toEqual([1, 2, 3, 4]);
  run(20000, 30);
  expect(governor.step).toBe(4);
});

test("a city without a lighter street goes straight to fewer pixels", () => {
  const { governor, run, ratio } = rig({ lighter: 0 });
  run(5100, 30);
  run(5100, 30);
  expect(governor.step).toBe(4);
  expect(ratio()).toBe(0.8);
});
