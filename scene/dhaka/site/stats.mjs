// Read the anonymous session-health data (dataset dhaka_telemetry, written by
// telemetry.js) through the Workers Analytics Engine SQL API. Local only: the
// site has no stats page, so the data never leaves the account.
//
//   DHAKA_STATS_TOKEN=<token> CLOUDFLARE_ACCOUNT_ID=<id> bun scene/dhaka/site/stats.mjs [report] [--days N]
//   bun scene/dhaka/site/stats.mjs --print [report] [--days N]   # the SQL only, no token needed
//
// reports: sessions, peak, fps, online, errors, or all (the default).
// the token needs only "Account Analytics: Read" (README.md, "Reading the data").
// wrangler's own login has no analytics scope, so it cannot run these queries.
const DATASET = "dhaka_telemetry";
const API = "https://api.cloudflare.com/client/v4/accounts/";

const since = (days) => `timestamp > NOW() - INTERVAL '${days}' DAY`;

/** Each report's SQL. Counts weight by _sample_interval, in case Analytics Engine samples. */
export const QUERIES = {
  sessions: (days) => [
    `SELECT toStartOfDay(timestamp) AS day, count(DISTINCT index1) AS sessions, sum(_sample_interval) AS events
FROM ${DATASET} WHERE ${since(days)} GROUP BY day ORDER BY day`,
  ],
  // distinct sessions per 5-minute bucket; the script keeps each hour's busiest bucket.
  peak: (days) => [
    `SELECT toStartOfInterval(timestamp, INTERVAL '5' MINUTE) AS bucket, count(DISTINCT index1) AS sessions
FROM ${DATASET} WHERE ${since(days)} GROUP BY bucket ORDER BY bucket`,
  ],
  fps: (days) => [
    `SELECT blob2 AS dev, blob4 AS fps, sum(_sample_interval) AS events
FROM ${DATASET} WHERE ${since(days)} AND blob4 != '' GROUP BY dev, fps ORDER BY dev, fps`,
  ],
  online: (days) => [
    `SELECT blob3 AS mode, count(DISTINCT index1) AS sessions, sum(_sample_interval) AS events, max(double2) AS peak_players
FROM ${DATASET} WHERE ${since(days)} GROUP BY mode ORDER BY mode`,
  ],
  // the three error slots, merged by the script.
  errors: (days) =>
    ["blob5", "blob6", "blob7"].map((slot) => `SELECT ${slot} AS error, sum(_sample_interval) AS events
FROM ${DATASET} WHERE ${since(days)} AND ${slot} != '' GROUP BY error ORDER BY events DESC LIMIT 25`),
};

const number = (value) => Number(value) || 0;
const hourOf = (bucket) => String(bucket).slice(0, 13) + ":00";

/** The busiest 5-minute bucket of each hour. */
export function peakPerHour(rows) {
  const hours = new Map();
  for (const { bucket, sessions } of rows) {
    const hour = hourOf(bucket);
    hours.set(hour, Math.max(hours.get(hour) ?? 0, number(sessions)));
  }
  return [...hours].map(([hour, peak]) => ({ hour, peak }));
}

/** Each fps bucket's share of a device's events, in percent. */
export function fpsShares(rows) {
  const totals = new Map();
  for (const { dev, events } of rows) totals.set(dev, (totals.get(dev) ?? 0) + number(events));
  return rows.map(({ dev, fps, events }) => ({
    dev, fps, events: number(events), share: Math.round((1000 * number(events)) / totals.get(dev)) / 10,
  }));
}

/** Online's share of sessions and the most players seen online at once. */
export function onlineShare(rows) {
  const sessions = rows.reduce((sum, row) => sum + number(row.sessions), 0);
  const online = rows.find((row) => row.mode === "online");
  return {
    sessions,
    onlineSessions: number(online?.sessions),
    onlineShare: sessions ? Math.round((1000 * number(online?.sessions)) / sessions) / 10 : 0,
    peakPlayers: number(online?.peak_players),
  };
}

export function mergeErrors(results, limit = 25) {
  const counts = new Map();
  for (const rows of results) for (const { error, events } of rows) counts.set(error, (counts.get(error) ?? 0) + number(events));
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([error, events]) => ({ error, events }));
}

const SHAPE = {
  sessions: ([rows]) => rows.map(({ day, sessions, events }) => ({ day: String(day).slice(0, 10), sessions: number(sessions), events: number(events) })),
  peak: ([rows]) => peakPerHour(rows),
  fps: ([rows]) => fpsShares(rows),
  online: ([rows]) => onlineShare(rows),
  errors: (results) => mergeErrors(results),
};

async function sql(query, { account, token }) {
  const response = await fetch(API + account + "/analytics_engine/sql", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: query + "\nFORMAT JSON",
  });
  const text = await response.text();
  if (!response.ok) throw Error(`Analytics Engine SQL API ${response.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).data ?? [];
}

function parse(argv) {
  const args = { reports: [], days: 7, print: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--print") args.print = true;
    else if (arg === "--days") args.days = Number(argv[++i]);
    else if (arg === "--help" || arg === "-h") args.help = true;
    else args.reports.push(arg);
  }
  if (!Number.isInteger(args.days) || args.days < 1 || args.days > 92) throw Error("--days takes 1 to 92 (data is kept three months)");
  if (!args.reports.length || args.reports.includes("all")) args.reports = Object.keys(QUERIES);
  for (const name of args.reports) if (!QUERIES[name]) throw Error(`unknown report ${name}: one of ${Object.keys(QUERIES).join(", ")}, all`);
  return args;
}

if (import.meta.main) {
  const args = parse(process.argv.slice(2));
  if (args.help) {
    console.log("usage: DHAKA_STATS_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… bun scene/dhaka/site/stats.mjs [sessions|peak|fps|online|errors|all] [--days N] [--print]");
    process.exit(0);
  }
  if (args.print) {
    for (const name of args.reports) console.log(`-- ${name}\n${QUERIES[name](args.days).join(";\n\n")};\n`);
    process.exit(0);
  }
  const token = process.env.DHAKA_STATS_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) {
    console.error("set DHAKA_STATS_TOKEN (an API token with Account Analytics: Read) and CLOUDFLARE_ACCOUNT_ID; see README.md");
    process.exit(2);
  }
  for (const name of args.reports) {
    const results = [];
    for (const query of QUERIES[name](args.days)) results.push(await sql(query, { account, token }));
    const shaped = SHAPE[name](results);
    console.log(`\n${name} (last ${args.days} days)`);
    if (Array.isArray(shaped)) console.table(shaped);
    else console.log(shaped);
  }
}
