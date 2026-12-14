// dhaka's copy of the shared street-audio.js, staged over it in the dhaka build
// only. the dhaka street is synthesised (dhaka-audio.js): it never fetches the
// toronto recordings, and builds itself in idle time after audio starts.
import { dhakaStreet } from "./dhaka-audio.js";

export function streetAudio(context, output, signal) {
  return dhakaStreet(context, output, signal);
}
