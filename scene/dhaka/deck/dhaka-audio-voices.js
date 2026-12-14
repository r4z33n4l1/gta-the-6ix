// dhaka's street voices, all synthesised: crows, wordless calls from bus
// conductors and vendors, pans and pots, passing motorbikes and three-wheelers,
// launch and water-taxi horns, and the loops under them. no recordings and no
// speech: a "call" is a pitched source through moving vowel formants.

import { clamp } from "./dhaka-audio-mix.js";

// vowel formants in hz, roughly an adult voice shouting.
export const VOWELS = {
  a: [800, 1250, 2600],
  e: [480, 1850, 2600],
  i: [320, 2250, 3000],
  o: [520, 880, 2500],
  u: [360, 800, 2400],
};

// a conductor's rhythm: quick syllables, a held call, then the hook again.
// each entry is [vowel, beats, pitch step]. no words, just the shape of a call.
export const CALLS = {
  conductor: [
    [["a", 0.5, 0], ["i", 0.5, 2], ["a", 1.4, -1], ["o", 0.5, 0], ["a", 0.5, 2], ["a", 1.6, -3]],
    [["o", 0.4, 0], ["a", 0.4, 0], ["e", 0.4, 2], ["a", 1.8, 0]],
    [["a", 0.45, 3], ["a", 0.45, 0], ["u", 0.45, 3], ["a", 0.45, 0], ["e", 1.5, -2]],
  ],
  vendor: [
    [["e", 0.6, 0], ["a", 0.6, 4], ["o", 1.6, 2], ["a", 0.5, 0], ["i", 1.4, -1]],
    [["a", 0.5, 5], ["a", 0.5, 4], ["o", 0.5, 2], ["e", 1.8, 0]],
  ],
};

// a long stereo buffer of white noise, filled in chunks so no one slice is slow.
export function noiseBuffer(context, seconds, random = Math.random) {
  const buffer = context.createBuffer(2, Math.round(context.sampleRate * seconds), context.sampleRate);
  const chunks = [];
  const size = 8192;
  for (let channel = 0; channel < 2; channel++)
    for (let start = 0; start < buffer.length; start += size)
      chunks.push(() => {
        const data = buffer.getChannelData(channel);
        const end = Math.min(buffer.length, start + size);
        for (let i = start; i < end; i++) data[i] = random() * 2 - 1;
      });
  return { buffer, chunks };
}

// rain drumming on tin: thousands of tiny pings at random pitches, a few deep
// knocks where a sheet flexes, rendered once into a loop.
export function tinRoofBuffer(context, seconds = 1.6, random = Math.random) {
  const rate = 22050;
  const buffer = context.createBuffer(2, Math.round(rate * seconds), rate);
  const chunks = [];
  for (let channel = 0; channel < 2; channel++) {
    for (let part = 0; part < 4; part++)
      chunks.push(() => {
        const data = buffer.getChannelData(channel);
        const drops = 130;
        for (let n = 0; n < drops; n++) {
          const knock = random() < 0.08;
          const hz = knock ? 380 + 600 * random() : 1700 + 3800 * random();
          const decay = knock ? 0.03 + 0.04 * random() : 0.004 + 0.012 * random();
          const amp = (knock ? 0.35 : 0.22) * random() ** 1.6;
          const at = Math.floor(((part + random()) / 4) * data.length);
          const span = Math.floor(decay * 5 * rate);
          const w = (2 * Math.PI * hz) / rate;
          for (let i = 0; i < span; i++) {
            const k = (at + i) % data.length; // wraps, so the loop has no seam
            data[k] += amp * Math.sin(w * i) * Math.exp(-i / (decay * rate));
          }
        }
      });
  }
  return { buffer, chunks };
}

export function createVoices(context, bus, noise, random = Math.random) {
  const pick = ([lo, hi]) => lo + (hi - lo) * random();

  // a point in the street: farther sounds are quieter and lose their top.
  function spot(distance, side) {
    const pan = context.createStereoPanner();
    pan.pan.value = clamp(side, -1, 1);
    const air = context.createBiquadFilter();
    air.type = "lowpass";
    air.frequency.value = clamp(10000 / (1 + distance / 35), 700, 10000);
    air.connect(pan).connect(bus);
    return { input: air, loud: 1 / (1 + distance / 15) };
  }
  function noiseSource(at, duration) {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.start(at, random() * (noise.duration - duration - 0.1));
    source.stop(at + duration + 0.05);
    return source;
  }
  function envelope(at, level, attack, hold, release) {
    const g = context.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + attack);
    g.gain.setValueAtTime(level, at + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    return g;
  }

  // a house crow: a harsh, falling "kaa", two to four in a row.
  function crow(at, distance, side) {
    const { input, loud } = spot(distance, side);
    const count = 1 + Math.floor(random() * 3.5);
    const pitch = pick([430, 560]);
    let t = at;
    for (let n = 0; n < count; n++) {
      const length = pick([0.22, 0.38]);
      const level = 0.05 * loud * (n === count - 1 ? 0.8 : 1);
      const env = envelope(t, level, 0.015, length * 0.45, length * 0.55);
      const throat = context.createBiquadFilter();
      throat.type = "bandpass";
      throat.frequency.value = pick([1150, 1500]);
      throat.Q.value = 2.2;
      env.connect(throat).connect(input);
      const voice = context.createOscillator();
      voice.type = "sawtooth";
      const f = pitch * (1 + (random() - 0.5) * 0.08);
      voice.frequency.setValueAtTime(f * 1.12, t);
      voice.frequency.linearRampToValueAtTime(f * 1.22, t + length * 0.25);
      voice.frequency.exponentialRampToValueAtTime(f * 0.78, t + length);
      // the rasp: noise ring-modulated by the voice.
      const rasp = context.createGain();
      rasp.gain.value = 0;
      voice.connect(rasp.gain);
      noiseSource(t, length).connect(rasp).connect(env);
      voice.connect(env);
      voice.start(t);
      voice.stop(t + length + 0.05);
      t += length + pick([0.12, 0.3]);
    }
  }

  // a wordless call: a glottal buzz through three vowel formants that glide
  // from syllable to syllable, with a breathy consonant at each onset.
  function call(kind, at, distance, side) {
    const pattern = CALLS[kind][Math.floor(random() * CALLS[kind].length)];
    const { input, loud } = spot(distance, side);
    const base = kind === "vendor" ? pick([190, 250]) : pick([210, 290]);
    const beat = kind === "vendor" ? pick([0.2, 0.26]) : pick([0.14, 0.19]);
    const total = pattern.reduce((sum, [, beats]) => sum + beats * beat, 0);
    const level = (kind === "vendor" ? 0.05 : 0.065) * loud;
    const voice = context.createOscillator();
    voice.type = "sawtooth";
    const vibrato = context.createOscillator();
    vibrato.frequency.value = 5.5;
    const depth = context.createGain();
    depth.gain.value = base * 0.012;
    vibrato.connect(depth).connect(voice.frequency);
    const out = context.createGain();
    out.gain.setValueAtTime(0.0001, at);
    out.connect(input);
    const formants = VOWELS.a.map((hz, i) => {
      const f = context.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.setValueAtTime(hz, at);
      f.Q.value = 7 + i * 3;
      const g = context.createGain();
      g.gain.value = [1, 0.55, 0.25][i];
      voice.connect(f).connect(g).connect(out);
      return f;
    });
    let t = at;
    for (const [vowel, beats, step] of pattern) {
      const length = beats * beat;
      const hz = base * 2 ** (step / 12);
      voice.frequency.setTargetAtTime(hz, t, 0.025);
      for (const [i, f] of formants.entries()) f.frequency.setTargetAtTime(VOWELS[vowel][i], t, 0.03);
      out.gain.setTargetAtTime(level, t, 0.012);
      out.gain.setTargetAtTime(level * 0.3, t + length * 0.8, 0.02);
      const breath = context.createBiquadFilter();
      breath.type = "highpass";
      breath.frequency.value = 2600;
      noiseSource(t, 0.05).connect(breath).connect(envelope(t, level * 0.6, 0.004, 0.015, 0.03)).connect(input);
      t += length;
    }
    // the last syllable drops off like a shout running out of breath.
    voice.frequency.setTargetAtTime(base * 0.8, t - 0.15, 0.08);
    out.gain.setTargetAtTime(0.0001, t, 0.05);
    for (const osc of [voice, vibrato]) {
      osc.start(at);
      osc.stop(t + 0.4);
    }
    return total;
  }

  // pans, pots and a hammer on sheet steel: short inharmonic pings.
  function clatter(at, distance, side) {
    const { input, loud } = spot(distance, side);
    const hits = 1 + Math.floor(random() * 3);
    for (let n = 0; n < hits; n++) {
      const t = at + n * pick([0.09, 0.22]);
      const base = pick([700, 2100]);
      const env = envelope(t, 0.035 * loud, 0.002, 0.005, pick([0.12, 0.4]));
      env.connect(input);
      for (const ratio of [1, 2.76, 5.4]) {
        const ping = context.createOscillator();
        ping.frequency.value = base * ratio * (1 + (random() - 0.5) * 0.02);
        const g = context.createGain();
        g.gain.value = 1 / ratio;
        ping.connect(g).connect(env);
        ping.start(t);
        ping.stop(t + 0.5);
      }
    }
  }

  // a motorbike or cng three-wheeler passing: rising then falling pitch as it
  // goes by (doppler), panning across, loudest at its closest.
  function pass(at, cng, side) {
    const length = pick(cng ? [1.8, 2.6] : [1.1, 1.8]);
    const base = cng ? pick([48, 62]) : pick([95, 135]);
    const close = pick([4, 14]);
    const { input, loud } = spot(close, 0);
    const pan = context.createStereoPanner();
    pan.pan.setValueAtTime(-side * 0.9, at);
    pan.pan.linearRampToValueAtTime(side * 0.9, at + length);
    const tone = context.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = cng ? 520 : 1600;
    const level = context.createGain();
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime((cng ? 0.06 : 0.04) * loud, at + length * 0.5);
    level.gain.exponentialRampToValueAtTime(0.0001, at + length);
    tone.connect(level).connect(pan).connect(input);
    const engine = context.createOscillator();
    engine.type = cng ? "square" : "sawtooth";
    engine.frequency.setValueAtTime(base * 1.08, at);
    engine.frequency.linearRampToValueAtTime(base * 1.03, at + length * 0.45);
    engine.frequency.linearRampToValueAtTime(base * 0.9, at + length * 0.6);
    const sources = [engine];
    if (cng) {
      // the two-stroke's lumpy putter.
      const putter = context.createGain();
      putter.gain.value = 0.5;
      const beat = context.createOscillator();
      beat.frequency.value = pick([8, 11]);
      const depth = context.createGain();
      depth.gain.value = 0.5;
      beat.connect(depth).connect(putter.gain);
      engine.connect(putter).connect(tone);
      sources.push(beat);
    } else engine.connect(tone);
    for (const s of sources) {
      s.start(at);
      s.stop(at + length + 0.05);
    }
  }

  // a river launch's deep wail, with an echo off the far bank; a water taxi's
  // two short toots. both are simple horn chords, not recordings of a vessel.
  function shipHorn(at, distance, side, launch, echo) {
    const { input, loud } = spot(distance, side);
    const length = launch ? pick([1.8, 3.2]) : pick([0.25, 0.4]);
    const blasts = launch ? (random() < 0.3 ? 2 : 1) : 2;
    const pitch = launch ? pick([92, 118]) : pick([280, 340]);
    const tone = context.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = launch ? 900 : 2200;
    tone.connect(input);
    if (echo) tone.connect(echo);
    let t = at;
    for (let b = 0; b < blasts; b++) {
      const env = envelope(t, (launch ? 0.11 : 0.05) * loud, launch ? 0.18 : 0.02, length, launch ? 0.6 : 0.08);
      env.connect(tone);
      for (const ratio of launch ? [1, 1.007, 1.5, 2] : [1, 1.25]) {
        const osc = context.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(pitch * ratio * 0.94, t);
        osc.frequency.linearRampToValueAtTime(pitch * ratio, t + 0.15);
        const g = context.createGain();
        g.gain.value = ratio >= 1.5 ? 0.35 : 1;
        osc.connect(g).connect(env);
        osc.start(t);
        osc.stop(t + length + 1);
      }
      t += length + (launch ? 0.9 : 0.12);
    }
  }

  return { crow, call, clatter, pass, shipHorn };
}

// continuous beds: a level param per bed, all silent until the mix raises them.
export function createBeds(context, bus, noise, tin) {
  const level = (target = bus) => {
    const g = context.createGain();
    g.gain.value = 0;
    g.connect(target);
    return g;
  };
  const band = (type, hz, q, source, target) => {
    const f = context.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    source.connect(f).connect(target);
    return f;
  };
  const loop = (buffer) => {
    const s = context.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.start(0, Math.random() * buffer.duration);
    return s;
  };
  const sources = [];
  const hiss = loop(noise);
  sources.push(hiss);

  // the motorbike swarm: several detuned engines wandering in pitch.
  const swarm = level();
  const swarmTone = context.createBiquadFilter();
  swarmTone.type = "bandpass";
  swarmTone.frequency.value = 620;
  swarmTone.Q.value = 0.7;
  swarmTone.connect(swarm);
  const engines = [84, 93, 104, 118].map((hz) => {
    const osc = context.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = hz;
    osc.connect(swarmTone);
    osc.start();
    sources.push(osc);
    return osc;
  });

  // the bazaar: a thick band of voices and a higher one of bargaining.
  const market = level();
  band("bandpass", 430, 1.4, hiss, market);
  const chatter = context.createGain();
  chatter.gain.value = 0.6;
  chatter.connect(market);
  band("bandpass", 1050, 2.2, hiss, chatter);

  // water against the embankment: low noise that swells and ebbs.
  const lap = level();
  const swell = context.createGain();
  swell.gain.value = 0.55;
  band("lowpass", 420, 0.8, hiss, swell);
  swell.connect(lap);
  for (const [hz, depth] of [[0.21, 0.3], [0.37, 0.18]]) {
    const lfo = context.createOscillator();
    lfo.frequency.value = hz;
    const g = context.createGain();
    g.gain.value = depth;
    lfo.connect(g).connect(swell.gain);
    lfo.start();
    sources.push(lfo);
  }

  // distant boat diesels thumping across the water.
  const boats = level();
  const diesel = context.createOscillator();
  diesel.type = "sawtooth";
  diesel.frequency.value = 31;
  const thump = context.createGain();
  thump.gain.value = 0.5;
  const beat = context.createOscillator();
  beat.frequency.value = 5.3;
  const depth = context.createGain();
  depth.gain.value = 0.5;
  beat.connect(depth).connect(thump.gain);
  band("lowpass", 150, 0.7, diesel, thump);
  thump.connect(boats);
  diesel.start();
  beat.start();
  sources.push(diesel, beat);

  // rain on tin roofs and awnings.
  const tinRoof = level();
  const drumming = loop(tin);
  drumming.connect(tinRoof);
  sources.push(drumming);

  return {
    swarm: swarm.gain,
    market: market.gain,
    lap: lap.gain,
    boats: boats.gain,
    tin: tinRoof.gain,
    // the swarm revs harder in a busy street and idles in a jam.
    rev(busy, now) {
      for (const [i, osc] of engines.entries())
        osc.frequency.setTargetAtTime((84 + i * 11) * (0.9 + 0.35 * busy) * (1 + (Math.random() - 0.5) * 0.06), now, 0.8);
    },
    stop() {
      for (const s of sources) {
        try {
          s.stop();
        } catch {}
      }
    },
  };
}
