// start the online worker alone under `wrangler dev --local` on 127.0.0.1, for
// the relay test, the load test and the two-browser check. only this worker is
// served: the site's large assets stay out of wrangler, which leaks loopback
// sockets with them. the signing key is random per run and lives in a .dev.vars
// inside a temporary folder, never in the repo.
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dir, "../../..");
const local = join(repo, "hosting/node_modules/.bin/wrangler");
export const wrangler = existsSync(local) ? local : Bun.which("wrangler");

export const randomKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(36))).toString("base64");

// vars: extra worker vars (DHAKA_HOST_CAP, DHAKA_SHARDS, DHAKA_STATS). key: a
// fixed key when a caller must sign passes itself.
export async function startRelay({ vars = {}, key = randomKey(), port = 0, quiet = true } = {}) {
  if (!wrangler) throw Error("wrangler is not installed (hosting/node_modules or PATH)");
  const dir = await mkdtemp(join(tmpdir(), "dhaka-relay-"));
  if (!port) {
    const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
    port = reservation.port;
    await reservation.stop(true);
  }
  const base = "http://127.0.0.1:" + port;
  const online = JSON.stringify(join(import.meta.dir, "worker.js"));
  // /ready for start-up and, with DHAKA_STATS=1, /__stats for the load test:
  // counters from the socket host, never anything about a player.
  await Bun.write(join(dir, "fixture.mjs"), `
    import { handleOnline } from ${online};
    import { driveKey, shardCount } from ${JSON.stringify(join(import.meta.dir, "districts.js"))};
    export { DhakaDriveRooms, DhakaDriveDistrict } from ${online};
    export default { async fetch(request, env, ctx) {
      const path = new URL(request.url).pathname;
      if (path === "/ready") return new Response("ready");
      if (path === "/__stats" && env.DHAKA_STATS === "1") {
        const hosts = shardCount(env) === 1 ? ["dhaka:drivers"]
          : [..."0123456789abcdef"].map(c => driveKey(c + "0000000-0000-4000-8000-000000000000"));
        const rows = await Promise.all(hosts.map(h => env.DHAKA_DRIVES.getByName(h).fetch("https://relay/stats").then(r => r.json())));
        return Response.json(rows);
      }
      return handleOnline(request, env, ctx);
    } };
  `);
  await Bun.write(join(dir, ".dev.vars"), "GUEST_TOKEN_KEY=" + key + "\n");
  await Bun.write(join(dir, "wrangler.json"), JSON.stringify({
    name: "dhaka-relay-local", main: "fixture.mjs", compatibility_date: "2026-06-01",
    vars,
    durable_objects: { bindings: [
      { name: "DHAKA_DRIVES", class_name: "DhakaDriveRooms" },
      { name: "DHAKA_DISTRICTS", class_name: "DhakaDriveDistrict" },
    ] },
    migrations: [{ tag: "dhaka-online-v1", new_sqlite_classes: ["DhakaDriveRooms", "DhakaDriveDistrict"] }],
  }));
  const worker = Bun.spawn([
    wrangler, "dev", "--local", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0",
    "--show-interactive-dev-session=false", "--log-level", "error",
  ], {
    cwd: dir, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
    stdout: quiet ? "ignore" : "inherit", stderr: "inherit",
  });
  let ready = false;
  for (let i = 0; i < 600 && worker.exitCode === null; i++) {
    const answer = await fetch(base + "/ready").catch(() => null);
    if (answer && await answer.text() === "ready") {
      ready = true;
      break;
    }
    await Bun.sleep(100);
  }
  async function stop() {
    worker.kill();
    await worker.exited;
    await rm(dir, { recursive: true, force: true });
  }
  if (!ready) {
    await stop();
    throw Error("local relay worker did not start");
  }
  return { base, key, worker, stop, dir };
}

// the workerd process under a wrangler started here, for cpu and memory samples.
export function workerdPid(root) {
  const queue = [root];
  while (queue.length) {
    const pid = queue.shift();
    const command = Bun.spawnSync(["ps", "-o", "command=", "-p", String(pid)]).stdout.toString();
    if (pid !== root && /workerd/.test(command) && /serve/.test(command)) return pid;
    const kids = Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().trim().split("\n").filter(Boolean);
    queue.push(...kids.map(Number));
  }
  return null;
}

// cpu seconds and resident megabytes of one process.
export function sample(pid) {
  const [time, rss] = Bun.spawnSync(["ps", "-o", "time=,rss=", "-p", String(pid)]).stdout.toString().trim().split(/\s+/);
  if (!time) return null;
  const parts = time.split(":").map(Number);
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return { cpu: seconds, rss: Number(rss) / 1024 };
}
