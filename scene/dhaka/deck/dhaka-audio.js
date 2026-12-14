// dhaka's street soundscape: the synthesised horn chorus of street-synth.js
// plus crows, bus conductors, bazaars, motorbike swarms, rain on tin and the
// water near hatirjheel, gulshan lake and the buriganga. it is all synthesis:
// nothing is downloaded and no upstream recording is used.
//
// nothing is built when audio starts. the first street update queues the build
// in idle slices, so the first key press only pays for the shared engine sounds.

import { synthStreet } from "./street-synth.js";
import { HOTSPOTS } from "./crowd.js";
import { lines, scenery, water } from "./water-routes.js";
import { idleQueue, nearKind, nearestWater, soundscape, wait, waterLevel, waterSegments } from "./dhaka-audio-mix.js";
import { createBeds, createVoices, noiseBuffer, tinRoofBuffer } from "./dhaka-audio-voices.js";

let segments;
const shores = () => (segments ??= waterSegments({ water, lines, scenery }));

export function dhakaStreet(context, output, signal, { spots = HOTSPOTS, queue = idleQueue(), random = Math.random } = {}) {
  // one bus for everything new, muffled by a cabin and by heavy rain.
  const bus = context.createBiquadFilter();
  bus.type = "lowpass";
  bus.frequency.value = 8500;
  bus.connect(output);

  let street, beds, voices, echo, ready = false, started = false, active = false;
  const next = {};
  let place = { market: 0, circle: 0, water: 0, river: 0 },
    nextPlace = 0;

  function build() {
    started = true;
    let noise, tin;
    const rest = [
      () => {
        // a slow echo off the far bank for horns on open water.
        echo = context.createDelay(1);
        echo.delayTime.value = 0.42;
        const feedback = context.createGain();
        feedback.gain.value = 0.32;
        const dull = context.createBiquadFilter();
        dull.type = "lowpass";
        dull.frequency.value = 700;
        echo.connect(dull).connect(feedback).connect(echo);
        dull.connect(bus);
      },
      () => (voices = createVoices(context, bus, noise.buffer, random)),
      () => {
        if (signal?.aborted) return;
        beds = createBeds(context, bus, noise.buffer, tin.buffer);
        ready = true;
        // start each kind of event at a random point in its cycle.
        for (const kind of ["crows", "conductors", "vendors", "clatter", "passes", "launch", "toots"])
          next[kind] = context.currentTime + 1 + 6 * random();
      },
    ];
    queue.add(
      () => (street = synthStreet(context, output, random)),
      () => {
        noise = noiseBuffer(context, 3, random);
        tin = tinRoofBuffer(context, 1.6, random);
        queue.add(...noise.chunks, ...tin.chunks, ...rest);
      },
    );
  }
  signal?.addEventListener("abort", () => beds?.stop());

  function where(eye, now) {
    if (now < nextPlace) return place;
    nextPlace = now + 0.5;
    const shore = nearestWater(eye.x, eye.z, shores());
    place = {
      market: nearKind(eye.x, eye.z, spots, "market"),
      circle: nearKind(eye.x, eye.z, spots, "circle"),
      water: waterLevel(shore.distance),
      river: shore.river,
    };
    return place;
  }

  return {
    // the same arguments synthStreet takes, from audio.js street().
    update(eye, people, axis, hour, inside, traffic, snow, jam = 0, activity = 1, wet = 0) {
      if (!started) build();
      street?.update(eye, people, axis, hour, inside, traffic, snow, jam, activity, wet);
      if (!ready) return;
      active = true;
      const now = context.currentTime;
      const at = where(eye, now);
      const mix = soundscape({ hour, wet, activity, traffic, jam, inside, ...at });
      bus.frequency.setTargetAtTime(inside ? 1300 : 9000 - 3000 * wet, now, 0.2);
      for (const name of ["swarm", "market", "tin", "lap", "boats"]) beds[name].setTargetAtTime(mix[name], now, 0.7);
      if (random() < 0.05) beds.rev(Math.min(1.4, 0.5 * activity + 0.5 * traffic), now);
      const side = () => (random() * 2 - 1) * 0.9;
      const fire = (kind, play) => {
        if (now < next[kind]) return;
        next[kind] = now + wait(mix[kind], random);
        // a rate too low to matter just checks again later.
        if (mix[kind] > 1e-3) play(now + 0.03);
      };
      fire("crows", (t) => voices.crow(t, 8 + 60 * random(), side()));
      fire("conductors", (t) => voices.call("conductor", t, 6 + 35 * random(), side()));
      fire("vendors", (t) => voices.call("vendor", t, 5 + 25 * random(), side()));
      fire("clatter", (t) => voices.clatter(t, 4 + 25 * random(), side()));
      fire("passes", (t) => voices.pass(t, random() < 0.45, random() < 0.5 ? -1 : 1));
      fire("launch", (t) => voices.shipHorn(t, 200 + 900 * random(), side(), true, echo));
      fire("toots", (t) => voices.shipHorn(t, 40 + 250 * random(), side(), false, echo));
    },
    leave() {
      street?.leave();
      if (!active) return;
      active = false;
      const now = context.currentTime;
      for (const name of ["swarm", "market", "tin", "lap", "boats"]) beds[name].setTargetAtTime(0, now, 0.06);
      for (const kind in next) next[kind] = Math.max(next[kind], now + 0.5);
    },
    get ready() {
      return ready;
    },
  };
}
