// the keepalive text pair the runtime answers on the relay's behalf. kept apart
// from rooms.js, which needs the workers runtime, so the client test can check
// that both halves agree.
export const keepalive = ["ping", "pong"];
