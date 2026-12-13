// the weather keeps reporting "rain" so grip, wipers, mirrors and road shaders
// stay on their existing wet paths. a monsoon only adds intensity on top.
// conditions.js writes this; weather.js and audio.js read it every frame.
export const monsoon = {
  // true while the toggle is on, whatever the sky preset says.
  on: false,
  // 0 for an ordinary shower, eased toward 1 while a monsoon downpour builds.
  level: 0,
  // counts lightning strikes so the audio can follow each flash with thunder.
  strikes: 0,
  // metres from the eye to the latest strike, for the thunder delay.
  distance: 0,
};

export const monsoonCity = (place) => place.key === "dhaka-drive";
