// three fictional dhaka stations, composed in code and played by the web audio
// clock. every note is generated here: no samples, streams, speech or real
// station names. a station is a tempo, a step length and a play(step, at) that
// schedules one step's notes.

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

// a small seeded generator, so a station's phrases repeat like a song would.
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// short bilingual traffic bulletins for the talk station's display. they are
// text on the radio's screen, never spoken.
export const BULLETINS = [
  ["মহাখালী ফ্লাইওভারে ধীরগতি", "Slow going on the Mohakhali flyover"],
  ["গুলশান ১ চত্বরে রিকশার সারি", "Rickshaw queues at Gulshan 1 circle"],
  ["বাড্ডা লিংক রোডে বাস থেমে আছে", "Buses standing on Badda link road"],
  ["হাতিরঝিলে ফাঁকা রাস্তা", "Clear run along Hatirjheel"],
  ["বনানী ১১ নম্বরে হর্ন কম বাজান", "Go easy on the horn on Banani 11"],
  ["বৃষ্টি আসছে, ছাতা সাথে রাখুন", "Rain on the way, keep an umbrella close"],
  ["নতুন বাজারে মোড়ে জট", "Knot of traffic at Notun Bazar"],
  ["কুড়িল বিশ্বরোডে স্বাভাবিক চলাচল", "Kuril road moving normally"],
];

export const stations = [
  { id: "jamjot", name: "Jamjot", title: "Jamjot traffic desk", bn: "জ্যামজট", bpm: 104, steps: 4 },
  { id: "ektara", name: "Ektara", title: "Songs of the river road", bn: "একতারা", bpm: 96, steps: 3 },
  { id: "beat", name: "Gali Beat", title: "Gali Beat after dark", bn: "গলি বিট", bpm: 88, steps: 4 },
];

// a kit of synth voices bound to one context and output.
export function instruments(context, output) {
  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const n = noise.getChannelData(0);
  const random = seeded(7);
  for (let i = 0; i < n.length; i++) n[i] = random() * 2 - 1;
  const plucks = new Map();

  function env(at, level, attack, decay, target = output) {
    const g = context.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(target);
    return g;
  }
  function osc(at, hz, length, wave, into) {
    const o = context.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(hz, at);
    o.connect(into);
    o.start(at);
    o.stop(at + length + 0.05);
    return o;
  }
  function hiss(at, length, type, hz, q, into) {
    const s = context.createBufferSource();
    s.buffer = noise;
    const f = context.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    s.connect(f).connect(into);
    s.start(at, Math.random() * 0.5);
    s.stop(at + length + 0.05);
  }
  // a plucked string by karplus-strong, rendered once per pitch and brightness.
  function string(midi, bright) {
    const key = midi * 2 + (bright ? 1 : 0);
    if (plucks.has(key)) return plucks.get(key);
    const rate = 22050;
    const buffer = context.createBuffer(1, Math.round(rate * 1.8), rate);
    const data = buffer.getChannelData(0);
    const period = Math.max(2, Math.round(rate / mtof(midi)));
    const line = new Float32Array(period);
    const r = seeded(midi + 11);
    for (let i = 0; i < period; i++) line[i] = r() * 2 - 1;
    const damp = bright ? 0.498 : 0.493;
    for (let i = 0, p = 0; i < data.length; i++) {
      const q = (p + 1) % period;
      const v = line[p];
      line[p] = damp * (v + line[q]);
      data[i] = v;
      p = q;
    }
    plucks.set(key, buffer);
    return buffer;
  }

  return {
    // a plucked string; bend glides the pitch like an ektara's squeezed neck.
    pluck(at, midi, level, { bright = false, bend = 0, length = 1.6 } = {}) {
      const s = context.createBufferSource();
      s.buffer = string(midi, bright);
      if (bend) {
        s.playbackRate.setValueAtTime(1, at + 0.06);
        s.playbackRate.exponentialRampToValueAtTime(2 ** (bend / 12), at + 0.3);
      }
      const g = env(at, level, 0.003, length);
      s.connect(g);
      s.start(at);
      s.stop(at + length + 0.1);
    },
    tone(at, midi, length, level, wave = "sine", { attack = 0.01, slide = 0, cutoff = 0 } = {}) {
      let into = env(at, level, attack, length);
      if (cutoff) {
        const f = context.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = cutoff;
        f.connect(into);
        into = f;
      }
      const o = osc(at, mtof(midi), length + attack, wave, into);
      if (slide) o.frequency.exponentialRampToValueAtTime(mtof(midi + slide), at + length * 0.7);
    },
    // a reed drone, like a harmonium held under a song.
    reed(at, midis, length, level) {
      const f = context.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 1400;
      const g = context.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(level, at + 0.25);
      g.gain.setValueAtTime(level, at + length - 0.3);
      g.gain.linearRampToValueAtTime(0.0001, at + length);
      f.connect(g).connect(output);
      for (const m of midis) for (const detune of [-4, 5]) {
        const o = osc(at, mtof(m), length, "sawtooth", f);
        o.detune.value = detune;
      }
    },
    // a breathy bamboo flute with a slow vibrato.
    flute(at, midi, length, level) {
      const g = env(at, level, 0.08, length);
      const o = osc(at, mtof(midi), length, "sine", g);
      const lfo = context.createOscillator();
      lfo.frequency.value = 5;
      const depth = context.createGain();
      depth.gain.value = mtof(midi) * 0.008;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(at + 0.15);
      lfo.stop(at + length);
      hiss(at, length, "bandpass", mtof(midi) * 2, 3, env(at, level * 0.25, 0.08, length));
    },
    drum(at, kind, level = 1) {
      if (kind === "kick") {
        const o = osc(at, 140, 0.5, "sine", env(at, 0.5 * level, 0.002, 0.42));
        o.frequency.exponentialRampToValueAtTime(42, at + 0.14);
      } else if (kind === "snare") {
        hiss(at, 0.22, "highpass", 1500, 0.7, env(at, 0.22 * level, 0.002, 0.2));
        osc(at, 190, 0.12, "triangle", env(at, 0.12 * level, 0.002, 0.1));
      } else if (kind === "hat") {
        hiss(at, 0.06, "highpass", 7500, 0.8, env(at, 0.06 * level, 0.001, 0.045));
      } else if (kind === "na") {
        // the tabla's ringing treble stroke.
        osc(at, 520, 0.35, "sine", env(at, 0.12 * level, 0.002, 0.3));
        hiss(at, 0.04, "bandpass", 3200, 2, env(at, 0.05 * level, 0.001, 0.03));
      } else if (kind === "ge") {
        // the bass drum's stroke, its pitch pushed up by the heel of the hand.
        const o = osc(at, 95, 0.5, "sine", env(at, 0.3 * level, 0.004, 0.45));
        o.frequency.exponentialRampToValueAtTime(150, at + 0.3);
      } else if (kind === "khol") {
        const o = osc(at, 210, 0.3, "sine", env(at, 0.2 * level, 0.002, 0.25));
        o.frequency.exponentialRampToValueAtTime(140, at + 0.12);
        hiss(at, 0.05, "bandpass", 1800, 1.5, env(at, 0.06 * level, 0.001, 0.04));
      } else if (kind === "kartal") {
        // small hand cymbals.
        for (const hz of [3100, 4630, 6120]) osc(at, hz, 0.3, "sine", env(at, 0.014 * level, 0.001, 0.28));
      }
    },
    sub(at, midi, length, level, glide = 0) {
      const o = osc(at, mtof(midi), length, "sine", env(at, level, 0.006, length));
      if (glide) o.frequency.exponentialRampToValueAtTime(mtof(midi + glide), at + 0.12);
    },
  };
}

// ---------------------------------------------------------------- jamjot
// a news bed: warm pulsing chords, a ticking clock and a marimba arpeggio, with
// a sting every eight bars when the bulletin on the screen changes.
const JAM_CHORDS = [[50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64], [45, 52, 57, 61]];
function jamjot(kit, step, at, beat) {
  // beat here is one sixteenth note.
  const bar = Math.floor(step / 16),
    i = step % 16;
  const chord = JAM_CHORDS[bar % 4];
  const sting = bar % 8 === 0;
  if (i === 0) for (const m of chord.slice(1)) kit.tone(at, m, beat * 15, 0.022, "triangle", { attack: 0.15, cutoff: 1600 });
  if (i % 8 === 0) kit.sub(at, chord[0] - 12, beat * 7, 0.16);
  if (i % 4 === 2) kit.drum(at, "hat", 0.7);
  if (i % 2 === 0 && !(sting && i < 8)) kit.tone(at, chord[(i / 2) % 4] + 12, 0.28, 0.035, "sine", { attack: 0.003 });
  if (i === 4 || i === 12) kit.drum(at, "khol", 0.6);
  // the sting: a bell-bright rise and two horn-like toots in tune.
  if (sting && i < 8) {
    if (i < 4) kit.tone(at, [62, 66, 69, 74][i], 0.5, 0.06, "triangle", { attack: 0.002 });
    if (i === 5 || i === 6) kit.tone(at, 74, 0.18, 0.04, "sawtooth", { cutoff: 2200 });
  }
}

// --------------------------------------------------------------- ektara
// a baul-inspired song in a folk mode (sa re ga ma pa dha komal ni), in
// dadra time: six beats, the khol's dha-ge-na under an ektara's drone and a
// dotara melody. the phrases are written here, varied by a seeded draw.
const FOLK = [0, 2, 4, 5, 7, 9, 10, 12, 14];
const PHRASES = [
  [4, 3, 2, 3, 4, -1, 5, 4, 3, 2, 1, 0],
  [0, 1, 2, 4, 4, 3, 2, -1, 1, 2, 1, 0],
  [5, 5, 6, 7, 6, 5, 4, -1, 3, 4, 3, 2],
  [7, 6, 5, 4, 5, 4, 3, 2, 1, -1, 1, 0],
];
const SONG = [0, 1, 0, 1, 2, 3, 2, 1];
function ektara(kit, step, at, beat, random) {
  const root = 50; // d
  const bar = Math.floor(step / 6),
    i = step % 6;
  const phrase = PHRASES[SONG[Math.floor(bar / 2) % SONG.length]];
  // the ektara: its one string twanged on the beat, bent on the off-beat.
  if (i === 0 || i === 3) kit.pluck(at, root, 0.11, { bend: i === 3 && bar % 2 ? 2 : 0 });
  if (i === 0 && bar % 4 === 0) kit.reed(at, [root - 12, root - 5], beat * 23.5, 0.018);
  // the khol and dugi: dha . ge | na . ge
  if (i === 0) {
    kit.drum(at, "ge", 0.8);
    kit.drum(at, "na", 0.6);
  }
  if (i === 2 || i === 5) kit.drum(at, "ge", 0.5);
  if (i === 3) kit.drum(at, "na", 0.8);
  if (i === 1 && random() < 0.4) kit.drum(at, "khol", 0.4);
  if (i === 0 || i === 3) kit.drum(at, "kartal", i ? 0.6 : 1);
  // the dotara sings the phrase, two notes a bar, with a turn now and then.
  const note = phrase[(bar % 2) * 6 + i];
  if (note >= 0 && i % 3 !== 2) {
    kit.pluck(at, root + 12 + FOLK[note], 0.09, { bright: true, length: 1.1 });
    if (random() < 0.12) kit.pluck(at + beat / 2, root + 12 + FOLK[Math.max(0, note - 1)], 0.05, { bright: true, length: 0.6 });
  }
  // a flute answers on every other verse.
  if (bar % 8 >= 4 && i === 0 && note >= 0) kit.flute(at, root + 24 + FOLK[note], beat * 2.6, 0.035);
}

// ------------------------------------------------------------ gali beat
// boom-bap at 88 with an 808 sub, a plucked hook in a minor mode with a flat
// second, and tabla strokes filling the end of each phrase.
const MINOR = [0, 1, 3, 5, 7, 8, 10, 12];
const PROGRESSION = [0, -4, -2, -5];
const HOOK = [4, -1, 3, 2, -1, 0, 2, -1, 4, 5, -1, 4, 3, -1, 2, 0];
function beat(kit, step, at, sixteenth, random) {
  const root = 45; // a
  const bar = Math.floor(step / 16),
    i = step % 16;
  const shift = PROGRESSION[bar % 4];
  const swing = i % 2 ? sixteenth * 0.18 : 0;
  const t = at + swing;
  if (i === 0 || i === 10 || (i === 7 && bar % 2)) kit.drum(t, "kick", 0.9);
  if (i === 4 || i === 12) kit.drum(t, "snare");
  if (i % 2 === 0) kit.drum(t, "hat", i % 4 ? 0.6 : 1);
  if (i === 0) kit.sub(t, root - 12 + shift, sixteenth * 7, 0.22, bar % 4 === 3 ? -2 : 0);
  if (i === 10) kit.sub(t, root - 12 + shift, sixteenth * 5, 0.18);
  // the hook rests for the first two bars of every eight.
  const hook = HOOK[i];
  if (bar % 8 >= 2 && hook >= 0) kit.tone(t, root + 12 + shift + MINOR[hook], 0.22, 0.04, "square", { attack: 0.003, cutoff: 1800 });
  // tabla fill on the fourth bar.
  if (bar % 4 === 3 && i >= 12) kit.drum(t, i % 2 ? "na" : "ge", 0.7);
  if (bar % 8 === 7 && i === 8) kit.flute(t, root + 24 + shift + MINOR[random() < 0.5 ? 4 : 2], sixteenth * 6, 0.03);
}

// play a station into output until the returned stop is called. steps are
// scheduled a little ahead in audio time, so a slow frame cannot move a beat.
// onBar(bar) lets the radio change its screen in time with the music.
export function score(context, output, station, onBar = () => {}) {
  const spec = stations[station];
  const step = 60 / spec.bpm / spec.steps;
  const mix = context.createGain();
  mix.connect(output);
  const kit = instruments(context, mix);
  const random = seeded(1000 + station);
  const play = [jamjot, ektara, beat][station];
  const perBar = station === 1 ? 6 : 16;
  let n = 0,
    next = context.currentTime + 0.06;
  function fill() {
    if (next < context.currentTime) next = context.currentTime + 0.02;
    while (next < context.currentTime + 0.3) {
      if (n % perBar === 0) onBar(n / perBar);
      play(kit, n, next, step, random);
      next += step;
      n++;
    }
  }
  fill();
  const timer = setInterval(fill, 100);
  return () => {
    clearInterval(timer);
    mix.gain.setTargetAtTime(0, context.currentTime, 0.02);
    setTimeout(() => mix.disconnect(), 150);
  };
}
