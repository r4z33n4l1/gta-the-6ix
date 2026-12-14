// a local, same-origin stand-in for the public site: Exact's static server for
// a built web-dist plus the local relay for /api/* and /drive, websocket
// included. used by check-online.mjs; also handy by hand:
//
//   bun scene/dhaka/online/serve-online.mjs path/to/web-dist [--port 8816]
//
// loopback only. the relay is `wrangler dev --local` with the online worker
// alone (local-relay.mjs), so the build's large assets never pass through it.
import { join, resolve } from "node:path";
import { startRelay } from "./local-relay.mjs";

const repo = resolve(import.meta.dir, "../../..");
const exact = process.env.EXACT || join(repo, ".exact/checkout");

async function freePort() {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = probe.port;
  await probe.stop(true);
  return port;
}

const isOnline = path => path.startsWith("/api/") || path === "/drive";

export async function serveOnline({ dist, port = 0, relayVars = {}, quiet = true } = {}) {
  const relay = await startRelay({ vars: relayVars, quiet });
  const sitePort = await freePort();
  const site = Bun.spawn([process.execPath, join(exact, "host/web/serve.mjs"), resolve(dist), "--port", String(sitePort), "--loopback"], {
    stdout: quiet ? "ignore" : "inherit", stderr: quiet ? "ignore" : "inherit",
  });
  const siteBase = "http://127.0.0.1:" + sitePort;
  for (let i = 0; ; i++) {
    if (await fetch(siteBase + "/").then(r => r.ok, () => false)) break;
    if (i > 200 || site.exitCode !== null) throw Error("the static server did not start");
    await Bun.sleep(100);
  }
  const server = Bun.serve({
    hostname: "127.0.0.1", port, idleTimeout: 120,
    async fetch(request, server) {
      const url = new URL(request.url);
      const online = isOnline(url.pathname);
      const target = new URL(url.pathname + url.search, online ? relay.base : siteBase);
      if (online && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
        const upgraded = server.upgrade(request, {
          data: { target: target.href.replace(/^http/, "ws"), cookie: request.headers.get("cookie") ?? "", queue: [] },
        });
        return upgraded ? undefined : new Response("upgrade failed", { status: 400 });
      }
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("accept-encoding");
      // the relay only trusts its own origin, which here is the proxy's stand-in.
      if (online && headers.has("origin")) headers.set("origin", relay.base);
      const body = ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer();
      let answer;
      // the static server sometimes resets a large download under load; a
      // read is safe to repeat.
      for (let tries = 0; ; tries++) {
        try {
          answer = await fetch(target, { method: request.method, headers, redirect: "manual", body });
          break;
        } catch (error) {
          if (body || tries >= 3) return new Response("upstream " + error.code, { status: 502 });
          await Bun.sleep(200 * (tries + 1));
        }
      }
      const out = new Headers(answer.headers);
      out.delete("content-encoding");
      out.delete("content-length");
      return new Response(answer.body, { status: answer.status, headers: out });
    },
    websocket: {
      open(ws) {
        const up = new WebSocket(ws.data.target, { headers: { Origin: relay.base, Cookie: ws.data.cookie } });
        ws.data.up = up;
        up.onopen = () => {
          for (const message of ws.data.queue) up.send(message);
          ws.data.queue = [];
        };
        up.onmessage = ({ data }) => ws.send(data);
        up.onclose = ({ code, reason }) => {
          try {
            ws.close(code >= 1000 && code !== 1005 && code !== 1006 ? code : 1011, reason);
          } catch {
            // the browser already left.
          }
        };
        up.onerror = () => {};
      },
      message(ws, message) {
        if (ws.data.up?.readyState === WebSocket.OPEN) ws.data.up.send(message);
        else ws.data.queue.push(message);
      },
      close(ws, code, reason) {
        try {
          ws.data.up?.close(code === 1005 || code === 1006 ? 1000 : code, reason);
        } catch {
          // already closed.
        }
      },
    },
  });
  const base = "http://127.0.0.1:" + server.port;
  return {
    base, relay,
    async stop() {
      server.stop(true);
      // the bun launcher may run the server as a child: stop both.
      Bun.spawnSync(["pkill", "-P", String(site.pid)]);
      site.kill();
      await site.exited;
      await relay.stop();
    },
  };
}

if (import.meta.main) {
  const dist = process.argv[2];
  if (!dist) throw Error("usage: bun scene/dhaka/online/serve-online.mjs path/to/web-dist [--port 8816]");
  const i = process.argv.indexOf("--port");
  const served = await serveOnline({ dist, port: i > 0 ? Number(process.argv[i + 1]) : 8816, quiet: false });
  console.log("serving " + served.base + "/ with the local relay at " + served.relay.base);
  process.on("SIGINT", async () => { await served.stop(); process.exit(0); });
}
