// a frame-time governor. when frames run long for a few seconds of steady
// animation, it lowers the render cost one step at a time: fewer pixels,
// then (where a city offers it) a lighter street, then fewer pixels again.
// a machine that holds its frame rate never leaves the first step, and the
// player's own settings are never saved over.
const SLOW = 24; // ms: below about 42 frames per second.
const SUSTAIN = 2000; // ms of slow frames before a step down.
const SETTLE = 3000; // ms after a step (or the first frame) before judging again.
const GAP = 120; // ms: a longer gap is a pause or an idle loop, not a slow frame.

export function qualityGovernor({ renderer, lighten = () => false, onStep = () => {} }) {
  const base = renderer.getPixelRatio();
  const steps = [
    () => renderer.setPixelRatio(Math.min(base, 1)),
    () => lighten(1),
    () => lighten(2),
    () => renderer.setPixelRatio(Math.min(base, 0.8)),
  ];
  let step = 0,
    last = 0,
    since = 0,
    slow = 0,
    average = 0;
  function frame(time) {
    const interval = last ? time - last : 0;
    last = time;
    if (!interval || interval > GAP) return;
    since += interval;
    // an exponential average over roughly the last 20 frames.
    average = average ? average + (interval - average) * 0.05 : interval;
    if (since < SETTLE || step >= steps.length) return;
    slow = average > SLOW ? slow + interval : 0;
    if (slow < SUSTAIN) return;
    // a step a city cannot take (no lighter street) passes to the next one.
    while (step < steps.length && steps[step++]() === false);
    since = slow = average = 0;
    onStep(step);
  }
  return {
    frame,
    get step() {
      return step;
    },
  };
}
