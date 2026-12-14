// the relay's load test: 50 to 200 headless bots against a local relay
// (`wrangler dev --local`, online worker only), some spread over the city's
// districts and some packed near gulshan 1. never the public site.
//
//   bun scene/dhaka/online/loadtest.mjs                 # every scenario, ~6 minutes
//   bun scene/dhaka/online/loadtest.mjs --only 100      # one size
//
// writes artifacts/dhaka/online/loadtest.json and prints a markdown table.
// workerd runs every durable object in one process, so in the default
// single-host mode its cpu and memory are the socket host's.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { bot } from "./bots.mjs";
import { sample, startRelay, workerdPid } from "./local-relay.mjs";

const repo = resolve(import.meta.dir, "../../..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const warm = Number(arg("warm", 8)), measure = Number(arg("seconds", 30));

const scenarios = [
  { name: "50 adaptive, half packed", bots: 50, packed: 0.5 },
  { name: "100 adaptive, half packed", bots: 100, packed: 0.5 },
  { name: "200 adaptive, half packed", bots: 200, packed: 0.5 },
  { name: "100 adaptive, all packed at Gulshan 1", bots: 100, packed: 1 },
  { name: "100 adaptive, all spread", bots: 100, packed: 0 },
  { name: "50 fixed 70 ms (old client)", bots: 50, packed: 0.5, policy: "fixed" },
  { name: "100 adaptive, 16 shards + district DOs", bots: 100, packed: 0.5, shards: "16" },
].filter(s => !arg("only") || String(s.bots) === arg("only") || s.name.includes(arg("only")));

const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
};

async function stats(base) {
  const rows = await (await fetch(base + "/__stats")).json();
  return rows.reduce((total, row) => {
    for (const key of ["messages", "poses", "rejected", "strikes", "kicked", "sent", "bytes", "exchanges", "rpc", "seats"]) {
      total[key] = (total[key] ?? 0) + (row[key] ?? 0);
    }
    return total;
  }, {});
}

async function run(scenario) {
  const vars = { DHAKA_STATS: "1", DHAKA_HOST_CAP: "400" };
  if (scenario.shards) vars.DHAKA_SHARDS = scenario.shards;
  const relay = await startRelay({ vars });
  const pid = workerdPid(relay.worker.pid);
  const idle = pid && sample(pid);
  const sent = new Map(), latency = [];
  const onPacket = (pose, now) => {
    const at = sent.get(pose.id + ":" + pose.pose.rpm);
    if (at !== undefined) latency.push(now - at);
  };
  const fleet = [];
  try {
    // join a few at a time, as players would, within the per-guest join limits.
    for (let i = 0; i < scenario.bots; i++) {
      fleet.push(await bot(relay.base, i, { policy: scenario.policy, packed: scenario.packed, sent, onPacket, view: i % 3 ? 31 : 12 }));
      if (i % 10 === 9) await Bun.sleep(50);
    }
    await Bun.sleep(warm * 1000);
    latency.length = 0;
    const before = await stats(relay.base);
    const cpu0 = pid && sample(pid);
    const up0 = fleet.reduce((n, b) => n + b.stats.up, 0), down0 = fleet.reduce((n, b) => n + b.stats.down, 0);
    const downBytes0 = fleet.reduce((n, b) => n + b.stats.downBytes, 0);
    const t0 = performance.now();
    let peak = 0;
    const sampler = setInterval(() => { const s = pid && sample(pid); if (s) peak = Math.max(peak, s.rss); }, 1000);
    await Bun.sleep(measure * 1000);
    clearInterval(sampler);
    const seconds = (performance.now() - t0) / 1000;
    const after = await stats(relay.base);
    const cpu1 = pid && sample(pid);
    const up = fleet.reduce((n, b) => n + b.stats.up, 0) - up0;
    const down = fleet.reduce((n, b) => n + b.stats.down, 0) - down0;
    const downBytes = fleet.reduce((n, b) => n + b.stats.downBytes, 0) - downBytes0;
    const messages = after.messages - before.messages;
    const exchanges = after.rpc - before.rpc;
    const alive = fleet.filter(b => b.stats.closed === null).length;
    const withPeers = fleet.filter(b => b.stats.peers > 0).length;
    const closes = {};
    for (const b of fleet) if (b.stats.closed !== null) closes[b.stats.closed] = (closes[b.stats.closed] ?? 0) + 1;
    const cpuSeconds = cpu1 && cpu0 ? cpu1.cpu - cpu0.cpu : null;
    return {
      ...scenario, seconds: Math.round(seconds), alive, withPeers, closes,
      upPerBot: +(up / scenario.bots / seconds).toFixed(2),
      doMessagesPerSecond: +(messages / seconds).toFixed(1),
      doMessagesPerBot: +(messages / scenario.bots / seconds).toFixed(2),
      rpcPerSecond: scenario.shards ? +(exchanges / seconds).toFixed(1) : 0,
      downPerBot: +(down / scenario.bots / seconds).toFixed(2),
      downKBps: +(downBytes / seconds / 1024).toFixed(1),
      rejected: after.rejected - before.rejected, kicked: after.kicked,
      cpuPercent: cpuSeconds === null ? null : +(100 * cpuSeconds / seconds).toFixed(1),
      cpuMsPerMessage: cpuSeconds === null || !messages ? null : +(1000 * cpuSeconds / messages).toFixed(3),
      rssIdleMB: idle ? Math.round(idle.rss) : null, rssPeakMB: Math.round(peak),
      latency: { samples: latency.length, p50: percentile(latency, 0.5), p95: percentile(latency, 0.95), p99: percentile(latency, 0.99) },
    };
  } finally {
    for (const b of fleet) b.close();
    await Bun.sleep(300);
    await relay.stop();
  }
}

const results = [];
for (const scenario of scenarios) {
  console.error("running", scenario.name);
  const result = await run(scenario);
  console.error(JSON.stringify(result));
  results.push(result);
}
const out = join(repo, "artifacts/dhaka/online");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "loadtest.json"), JSON.stringify({ when: new Date().toISOString(), machine: process.platform + " " + process.arch, results }, null, 2));
console.log("| Scenario | Bots alive | Up msg/bot/s | DO msg/s | RPC/s | Down msg/bot/s | CPU % of a core | CPU ms/msg | RSS peak MB | Fan-out p50/p95/p99 ms |");
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const r of results) {
  console.log(`| ${r.name} | ${r.alive}/${r.bots} | ${r.upPerBot} | ${r.doMessagesPerSecond} | ${r.rpcPerSecond} | ${r.downPerBot} | ${r.cpuPercent} | ${r.cpuMsPerMessage} | ${r.rssPeakMB} | ${r.latency.p50}/${r.latency.p95}/${r.latency.p99} |`);
}
