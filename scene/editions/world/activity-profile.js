import { place } from "./location.js";

// nyc dot 2024 samples by local clock hour. see ../activity for the queries.
// normalizing the mean per interval avoids weighting hours by sensor uptime.
function measured(peak, totals, samples) {
  const volumes = totals.map((value, hour) => value / samples[hour]);
  const max = Math.max(...volumes);
  return volumes.map((value) => 0.2 + (peak - 0.2) * (value / max));
}

const profiles = {
  "New York": {
    traffic: measured(
      1.28,
      [215250, 145212, 105818, 92737, 120682, 202764, 330806, 450057, 469181, 457066, 454488, 468454,
       486091, 509908, 539262, 556545, 558316, 556015, 527796, 479128, 431095, 379319, 334387, 284758],
      [3966, 3967, 3963, 3964, 3966, 3967, 3966, 3972, 3967, 3964, 3966, 3968,
       3968, 3968, 3968, 3968, 3967, 3967, 3966, 3967, 3968, 3967, 3967, 3966],
    ),
    walking: measured(
      1,
      [37122, 21912, 18442, 15308, 18842, 27274, 53714, 96006, 128462, 123372, 130018, 136256,
       136384, 149018, 158438, 166858, 170830, 168580, 153716, 127526, 99720, 77830, 61536, 51622],
      [21904, 21904, 21856, 21904, 21904, 21904, 21904, 21904, 21904, 21904, 21904, 21904,
       21904, 21908, 21920, 21920, 21920, 21920, 21920, 21920, 21920, 21920, 21920, 21920],
    ),
  },
  // authored gameplay curves, not observations. two commuting peaks, a later
  // evening in dubai and fewer outdoor walkers during its midday heat.
  "San Francisco": {
    traffic: [0.37, 0.27, 0.24, 0.22, 0.31, 0.52, 0.75, 1.08, 1.21, 1.05, 0.97, 0.92,
              1.04, 1, 1.05, 1.12, 1.23, 1.28, 1.15, 0.92, 0.77, 0.68, 0.57, 0.45],
    walking: [0.33, 0.26, 0.23, 0.2, 0.22, 0.28, 0.44, 0.69, 0.93, 0.84, 0.76, 0.83,
              1, 0.95, 0.81, 0.82, 0.86, 0.99, 0.9, 0.78, 0.71, 0.65, 0.54, 0.41],
  },
  Beirut: {
    traffic: [0.55, 0.4, 0.29, 0.24, 0.25, 0.37, 0.68, 1.12, 1.25, 1.11, 0.97, 0.92,
              0.99, 1.04, 1.1, 1.15, 1.23, 1.28, 1.16, 1, 0.94, 0.9, 0.79, 0.67],
    walking: [0.42, 0.31, 0.24, 0.2, 0.21, 0.29, 0.46, 0.68, 0.84, 0.89, 0.9, 0.94,
              0.98, 0.96, 0.87, 0.82, 0.85, 0.93, 1, 0.98, 0.91, 0.8, 0.68, 0.53],
  },
  Dubai: {
    traffic: [0.72, 0.53, 0.38, 0.31, 0.29, 0.42, 0.64, 1.01, 1.21, 1.18, 1, 0.91,
              0.92, 0.94, 0.97, 1.02, 1.11, 1.22, 1.28, 1.23, 1.11, 1.04, 0.96, 0.85],
    walking: [0.61, 0.43, 0.31, 0.24, 0.2, 0.28, 0.48, 0.69, 0.78, 0.75, 0.69, 0.61,
              0.56, 0.49, 0.46, 0.5, 0.59, 0.72, 0.86, 0.97, 1, 0.98, 0.9, 0.76],
  },
  // authored, not measured. dhaka's streets stay saturated from the morning
  // office rush until late evening, with the longest jams after work. goods
  // trucks enter the city overnight, so the small hours never empty out.
  Dhaka: {
    traffic: [0.66, 0.54, 0.47, 0.44, 0.46, 0.62, 0.94, 1.3, 1.48, 1.5, 1.42, 1.34,
              1.3, 1.32, 1.36, 1.42, 1.5, 1.58, 1.6, 1.52, 1.4, 1.24, 1.02, 0.82],
    walking: [0.34, 0.25, 0.21, 0.2, 0.28, 0.47, 0.7, 0.86, 0.94, 0.93, 0.9, 0.88,
              0.85, 0.84, 0.86, 0.9, 0.96, 1, 1, 0.97, 0.9, 0.77, 0.6, 0.45],
  },
};

// each hourly bin represents its midpoint. interpolate over midnight too.
export function activityAt(hour, city = place.city) {
  const profile = profiles[city];
  if (!profile || !Number.isFinite(hour)) return { traffic: 1, walking: 1 };
  const time = (((hour - 0.5) % 24) + 24) % 24;
  const i = Math.floor(time), j = (i + 1) % 24, t = time - i;
  const blend = (values) => values[i] + (values[j] - values[i]) * t;
  return { traffic: blend(profile.traffic), walking: blend(profile.walking) };
}
