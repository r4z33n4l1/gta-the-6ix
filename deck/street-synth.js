// a street mix built entirely from oscillators and generated noise, so a city
// can sound busy without loading any recording. horns are original synthesis:
// detuned reeds for cars, a low chord for buses and trucks, a thin buzzer for
// three-wheelers and motorbikes, and a struck bell for cycle rickshaws.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// each voice: base pitch range, partial ratios, duration range, taps per call and a timbre.
export const hornVoices = {
  car: { pitch: [385, 470], ratios: [1, 1.26], length: [0.16, 0.55], taps: [1, 3], wave: "sawtooth", band: 1500 },
  bus: { pitch: [196, 247], ratios: [1, 1.19, 1.5], length: [0.55, 1.3], taps: [1, 2], wave: "sawtooth", band: 900 },
  three: { pitch: [610, 760], ratios: [1, 1.012], length: [0.09, 0.2], taps: [2, 5], wave: "square", band: 2300 },
  bike: { pitch: [820, 960], ratios: [1], length: [0.08, 0.16], taps: [1, 3], wave: "square", band: 2800 },
  bell: { pitch: [2150, 2450], ratios: [1, 1.47, 2.09, 2.76], length: [0.5, 0.7], taps: [2, 4], wave: "sine", band: 0 },
};
// how often each voice speaks. the mix favours small vehicles and rickshaws.
const chorus = [
  ["car", 0.34],
  ["three", 0.24],
  ["bell", 0.2],
  ["bike", 0.12],
  ["bus", 0.1],
];

export function pickVoice(r) {
  for (const [name, share] of chorus) {
    if (r < share) return name;
    r -= share;
  }
  return "car";
}

// horn calls per second near the listener. jams and wet streets both shorten tempers.
// past four waiting vehicles each extra one adds less, up to a dense jam's chorus.
export function hornRate(activity, stuck, wet = 0) {
  const queue = 0.55 * Math.min(4, stuck) + 0.16 * clamp(stuck - 4, 0, 12);
  return clamp(0.12 + 1.05 * activity + queue, 0, 4.6) * (1 + 0.25 * wet);
}

export function synthStreet(context, output, random = Math.random) {
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = -3;
  filter.frequency.value = 8500;
  filter.connect(output);

  // two seconds of brown and white noise, decorrelated per channel.
  const length = Math.round(context.sampleRate * 2);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let brown = 0;
    for (let i = 0; i < length; i++) {
      const white = random() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      data[i] = channel ? white * 0.5 : brown * 3.2;
    }
  }
  const noise = context.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  const split = context.createChannelSplitter(2);
  noise.connect(split);
  const level = () => {
    const g = context.createGain();
    g.gain.value = 0;
    g.connect(filter);
    return g;
  };
  function band(channel, type, frequency, q) {
    const f = context.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    const g = level();
    split.connect(f, channel);
    f.connect(g);
    return g.gain;
  }
  // a low wall of distant engines, tyre hiss and a murmur of voices and vendors.
  const drone = band(0, "lowpass", 260, 0.6);
  const hiss = band(1, "bandpass", 1350, 0.7);
  const murmur = band(1, "bandpass", 520, 1.6);
  // the two-stroke putter of idling three-wheelers, pulsed by a slow beat.
  const putter = level();
  const engine = context.createOscillator();
  engine.type = "sawtooth";
  engine.frequency.value = 38;
  const tone = context.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 180;
  const throb = context.createGain();
  throb.gain.value = 0.5;
  const beat = context.createOscillator();
  beat.frequency.value = 9.5;
  const depth = context.createGain();
  depth.gain.value = 0.5;
  beat.connect(depth).connect(throb.gain);
  engine.connect(tone).connect(throb).connect(putter);
  noise.start();
  engine.start();
  beat.start();

  let next = 0,
    active = false;
  function voice(name, at, distance, side) {
    const v = hornVoices[name];
    const pitch = v.pitch[0] + (v.pitch[1] - v.pitch[0]) * random();
    const taps = v.taps[0] + Math.floor(random() * (v.taps[1] - v.taps[0] + 1));
    const span = v.length[0] + (v.length[1] - v.length[0]) * random();
    const loud = (name === "bus" ? 0.06 : name === "bell" ? 0.03 : 0.04) / (1 + distance / 18);
    const pan = context.createStereoPanner();
    pan.pan.value = side;
    // farther calls lose their edge before they reach the listener.
    const air = context.createBiquadFilter();
    air.type = "lowpass";
    air.frequency.value = clamp(9000 / (1 + distance / 40), 900, 9000);
    air.connect(pan).connect(filter);
    let end = at;
    for (let k = 0; k < taps; k++) {
      // bells ring fast; horns leave a breath between taps.
      const start = end + (k ? (name === "bell" ? 0.13 : 0.08 + 0.1 * random()) : 0);
      const hold = name === "bell" ? span : k === taps - 1 ? span : Math.min(span, 0.22);
      const envelope = context.createGain();
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(loud, start + (name === "bell" ? 0.003 : 0.018));
      if (name === "bell") envelope.gain.exponentialRampToValueAtTime(0.0001, start + hold);
      else {
        envelope.gain.setValueAtTime(loud, start + hold);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + hold + 0.05);
      }
      let sink = envelope;
      if (v.band) {
        const reed = context.createBiquadFilter();
        reed.type = "bandpass";
        reed.frequency.value = v.band;
        reed.Q.value = 0.9;
        envelope.connect(reed);
        sink = reed;
      }
      sink.connect(air);
      for (const [i, ratio] of v.ratios.entries()) {
        const osc = context.createOscillator();
        osc.type = v.wave;
        // a slightly sour interval sounds like a cheap horn, not a synthesizer.
        osc.frequency.value = pitch * ratio * (1 + (random() - 0.5) * 0.012);
        if (name === "bell") {
          const partial = context.createGain();
          partial.gain.value = 1 / (1 + i * 1.6);
          osc.connect(partial).connect(envelope);
        } else osc.connect(envelope);
        osc.start(start);
        osc.stop(start + hold + 0.08);
      }
      end = start + hold;
    }
  }

  return {
    // traffic: nearby moving-vehicle weight. jam: vehicles waiting nearby.
    // activity: the hourly traffic profile. wet: 0 dry, 1 for a downpour.
    update(eye, people, axis, hour, inside, traffic, snow, jam = 0, activity = 1, wet = 0) {
      const now = context.currentTime;
      active = true;
      let crowd = 0;
      for (const person of people) {
        const distance = Math.hypot(person.x - eye.x, person.z - eye.z);
        if (distance < 30) crowd += (1 - distance / 30) ** 2;
      }
      const daylight = clamp(Math.min((hour - 5) / 2, (22.5 - hour) / 2), 0, 1);
      const exposure = inside ? 0.45 : 1;
      const busy = clamp(0.35 * activity + 0.4 * Math.min(1.5, traffic), 0, 1.4);
      filter.frequency.setTargetAtTime(inside ? 1150 : 8500 - 2600 * wet, now, 0.15);
      drone.setTargetAtTime(exposure * (0.05 + 0.1 * busy), now, 0.6);
      hiss.setTargetAtTime(exposure * (0.012 + 0.02 * busy) * (1 + 1.4 * wet), now, 0.6);
      murmur.setTargetAtTime(exposure * (0.004 + 0.018 * daylight * Math.min(1, crowd / 3 + 0.35 * activity)), now, 0.8);
      putter.gain.setTargetAtTime(exposure * 0.014 * clamp(jam / 3 + 0.25 * activity, 0, 1), now, 0.5);
      if (now < next) return;
      // poisson spacing, scheduled slightly ahead so the timing is exact.
      const rate = hornRate(activity, jam, wet) * (0.5 + 0.5 * daylight) * (inside ? 0.8 : 1);
      next = now + -Math.log(1 - random() * 0.98) / Math.max(0.05, rate);
      const name = pickVoice(random());
      const distance = 6 + 70 * random() ** 1.6;
      voice(name, now + 0.03, distance, (random() * 2 - 1) * 0.85);
    },
    leave() {
      if (!active) return;
      active = false;
      const now = context.currentTime;
      for (const g of [drone, hiss, murmur, putter.gain]) g.setTargetAtTime(0, now, 0.06);
      next = now + 0.5;
    },
  };
}
