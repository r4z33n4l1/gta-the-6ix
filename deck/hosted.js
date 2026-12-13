// only the hosted game uses same-origin services. local launchers still bind to loopback.
const page = globalThis.location;
export const hosted = page?.pathname === "/play/" &&
  (page.protocol === "https:" || page.hostname === "localhost" || page.hostname === "127.0.0.1");
export const menuHref = hosted ? "/" : "https://playthe6ix.com/";
