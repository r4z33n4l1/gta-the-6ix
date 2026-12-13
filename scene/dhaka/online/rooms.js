// the dhaka relay's durable objects. adapted from the upstream project's
// hosting/drive-rooms.js and hosting/district.js (MIT, see LICENSE). changes:
// guest identity in place of accounts, no driver numbers, dhaka districts and
// bounds, bengali names, an apac location hint and a configurable host cap.

import { DurableObject } from "cloudflare:workers";
import { finishes } from "../../../deck/vehicle-options.js";
import { checkName } from "../deck/dhaka-names.js";
import { cleanPose, coverage, home, hostCap, locationHint, presenceKey, viewLimits } from "./districts.js";
import { burst, frameMs, JoinWindows, messageBytes, spend } from "./limits.js";
import { Neighborhood, distanceSquared, exitRadius } from "./neighborhood.js";

const colors = finishes.map(([, color]) => color);
const idleMs = 25_000;
const refreshMs = 600_000;
export const closeGraceMs = 1000;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// the guest id stays on the socket host. districts and browsers see a seat id.
const publicInfo = ({ id, name, color }) => ({ id, name, color });

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

// the worker passes the checked name percent-encoded, since headers are bytes.
function headerName(request) {
  try {
    const raw = request.headers.get("X-Driver-Name");
    const checked = raw && checkName(decodeURIComponent(raw));
    return checked?.ok ? checked.name : null;
  } catch {
    return null;
  }
}

// leases are transient. a socket host renews its entire slice in one call,
// so a cold district rebuilds from live connections without logging journeys.
export class DhakaDriveDistrict extends DurableObject {
  grid = new Neighborhood();
  hosts = new Map();
  views = new Map();
  arrivals = new Map();

  exchange(host, drivers) {
    const now = Date.now();
    const current = new Set(drivers.map(d => d.id));
    for (const [key, lease] of this.hosts) {
      if (key !== host && lease.until > now) continue;
      for (const id of lease.ids) {
        if (key === host && current.has(id)) continue;
        this.grid.remove(id);
        this.views.delete(id);
      }
      this.hosts.delete(key);
    }
    if (current.size) this.hosts.set(host, { ids: current, until: now + 2500 });
    for (const driver of drivers) this.grid.put(driver);

    // a crowded junction sends one copy of each visible pose to this host.
    const peers = new Map();
    const rows = [];
    for (const { id, limit } of drivers) {
      if (!limit) continue;
      const visible = this.grid.nearby(id, this.views.get(id), limit);
      const ids = visible.map(peer => peer.id);
      this.views.set(id, ids);
      rows.push([id, ids]);
      for (const peer of visible) peers.set(peer.id, peer);
    }
    return { rows, peers };
  }

  // the separate presence instance sees seat ids and paint only, never positions.
  // a reservation covers the short gap before the first population report.
  reserve(id) {
    const now = Date.now();
    const counts = new Map(colors.map(color => [color, 0]));
    for (const [other, entry] of this.arrivals) {
      if (entry.until <= now) this.arrivals.delete(other);
      else counts.set(entry.color, counts.get(entry.color) + 1);
    }
    let best = colors[0];
    for (const [color, count] of counts) if (count < counts.get(best)) best = color;
    this.arrivals.set(id, { color: best, until: now + 10_000 });
    return best;
  }

  population(host, drivers) {
    const now = Date.now();
    for (const [id, player] of this.arrivals) {
      if (player.host === host || player.until <= now) this.arrivals.delete(id);
    }
    for (const [id, color] of drivers) this.arrivals.set(id, { host, color, until: now + 10_000 });
    return this.arrivals.size;
  }
}

// a single socket follows the driver through the city. only public snapshots
// cross into districts. the guest id and session deadlines stay here.
export class DhakaDriveRooms extends DurableObject {
  clients = new Map();
  accounts = new Map();
  joins = new JoinWindows();
  districts = new Map();
  joining = new Map();
  nextCount = 0;

  constructor(ctx, env) {
    super(ctx, env);
    this.host = ctx.id.toString();
    const cap = Number(env.DHAKA_HOST_CAP);
    this.cap = Number.isInteger(cap) && cap > 0 && cap <= hostCap ? cap : hostCap;
    for (const socket of ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const driver = socket.deserializeAttachment();
      if (driver?.ended) socket.close(1000, "ended");
      else this.attach(socket, driver);
    }
    if (this.clients.size) this.schedule(0);
  }

  attach(socket, driver) {
    // derived subscriptions are rebuilt on wake. keep socket attachments small.
    const entry = { socket, driver, seen: new Map(), roster: "", synced: Date.now() };
    this.clients.set(socket, entry);
    this.accounts.set(driver.account, entry);
    this.nextCount = 0;
  }

  presence() {
    return this.env.DHAKA_DISTRICTS.getByName(presenceKey, { locationHint });
  }

  async reserve(id) {
    try {
      return await this.presence().reserve(id);
    } catch {
      return colors[parseInt(id[0], 16) % colors.length];
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const account = request.headers.get("X-Player-Id");
    if (!uuid.test(account) || url.search) return new Response(null, { status: 403 });
    const old = this.accounts.get(account);
    if (url.pathname === "/leave" && request.method === "POST") {
      this.joining.delete(account);
      if (old) this.remove(old.socket, 4001, "left");
      return new Response(null, { status: 204 });
    }
    let name = headerName(request);
    if (url.pathname === "/rename" && request.method === "POST") {
      if (!name) return new Response(null, { status: 403 });
      const pending = this.joining.get(account);
      if (pending) pending.name = name;
      if (old && old.driver.name !== name) {
        old.driver.name = name;
        old.socket.serializeAttachment(old.driver);
        if (old.driver.pose) {
          // refresh quiet districts without advancing the parked car's pose timestamp.
          for (const key of coverage(old.driver.pose)) {
            const link = this.districts.get(key);
            if (link) link.due = 0;
          }
          this.schedule(10);
        } else this.deliver(old, [], Date.now());
      }
      return new Response(null, { status: 204 });
    }
    if (url.pathname !== "/drive" || request.method !== "GET" ||
        request.headers.get("Upgrade")?.toLowerCase() !== "websocket" || !name) {
      return new Response(null, { status: 403 });
    }
    if (!this.joins.admit(account, Date.now())) return new Response(null, { status: 429 });
    if (!old && this.clients.size >= this.cap) return new Response(null, { status: 503 });

    const id = old?.driver.id ?? crypto.randomUUID();
    const previous = old?.driver;
    let color = previous?.color;
    if (!old) {
      // a later tab or a forget invalidates this join during the remote call.
      const pending = { name };
      this.joining.set(account, pending);
      color = await this.reserve(id);
      if (this.joining.get(account) !== pending) return new Response(null, { status: 409 });
      this.joining.delete(account);
      name = pending.name;
      if (this.clients.size >= this.cap) return new Response(null, { status: 503 });
    }
    const now = Date.now();
    const driver = {
      account, name, id, color,
      pose: previous?.pose ?? null, timestamp: previous?.timestamp ?? 0,
      idle: now + idleMs, refresh: now + refreshMs, credits: burst, updated: now,
      limit: viewLimits.mobile, frames: false,
    };
    const [browser, socket] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment(driver);
    if (old) this.remove(old.socket, 4002, "connected elsewhere");
    this.attach(socket, driver);
    send(socket, { type: "welcome", nearby: true, me: driver.id, now, players: [publicInfo(driver)], poses: [] });
    this.schedule(10);
    if (this.clients.size === 1) await this.ctx.storage.setAlarm(driver.idle);
    return new Response(null, { status: 101, webSocket: browser });
  }

  webSocketMessage(socket, raw) {
    const entry = this.clients.get(socket);
    if (!entry) return;
    const player = entry.driver;
    const now = Date.now();
    if (this.expired(socket, player, now)) return;
    const invalid = () => this.remove(socket, 1008, "invalid drive message");
    if (!spend(player, now) || typeof raw !== "string" || raw.length > messageBytes) return invalid();
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return invalid();
    }
    if (msg?.type === "leave") return this.remove(socket);
    if (msg?.type === "ping" && Number.isFinite(msg.echo)) {
      send(socket, { type: "pong", echo: msg.echo, now });
    } else if (msg?.type === "view" && !player.frames &&
               Number.isInteger(msg.limit) && msg.limit >= 1 && msg.limit <= viewLimits.desktop) {
      player.frames = true;
      player.limit = msg.limit;
    } else if (msg?.type === "away") {
      // paused, in transit or flying. withdraw the street position until they return.
      player.pose = null;
      this.deliver(entry, [], now);
      this.schedule(frameMs);
    } else if (msg?.type === "pose") {
      const pose = cleanPose(msg.pose);
      if (!pose) return invalid();
      player.pose = pose;
      player.timestamp = Math.max(now, player.timestamp + 1);
      player.color = pose.paint;
      this.schedule(frameMs);
    } else return invalid();
    player.idle = now + idleMs;
    socket.serializeAttachment(player);
  }

  // coalesce movement from a socket host into one exchange per touched district.
  // never queue ticks behind a slow exchange. quiet streets poll less often.
  schedule(delay) {
    const due = Date.now() + delay;
    if (this.timer && this.due <= due) return;
    clearTimeout(this.timer);
    this.due = due;
    this.timer = setTimeout(() => this.tick(), delay);
  }

  tick() {
    this.timer = null;
    const now = Date.now();
    const groups = new Map();
    const viewers = new Map();
    for (const entry of this.clients.values()) {
      const { driver } = entry;
      const { id, pose, timestamp, limit } = driver;
      if (!pose) continue;
      viewers.set(id, entry);
      const district = home(pose);
      for (const key of coverage(pose)) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ ...publicInfo(driver), pose, timestamp, limit: key === district ? limit : 0 });
      }
    }
    // explicitly withdraw a host's last driver from a district on exit.
    for (const key of this.districts.keys()) if (!groups.has(key)) groups.set(key, []);
    if (now >= this.nextCount && !this.counting) {
      this.nextCount = now + 3000;
      this.counting = true;
      this.ctx.waitUntil(this.count().catch(() => {
        // a missed population count should never stop movement.
      }).finally(() => { this.counting = false; }));
    }
    let delay = 300;
    for (const [key, group] of groups) {
      // at most one request per district in flight. drop intermediate samples
      // behind a slow district instead of blocking the entire socket host.
      const link = this.districts.get(key) ?? { since: 0, due: 0, busyUntil: 0 };
      if (link.pending) {
        delay = frameMs;
        continue;
      }
      if (group.length !== link.size || group.some(p => p.timestamp >= link.since)) link.busyUntil = now + 500;
      const due = link.busyUntil > now ? link.since + frameMs : link.due;
      if (group.length && now < due) {
        delay = Math.min(delay, due - now);
        continue;
      }
      link.since = now;
      link.size = group.length;
      link.due = now + (group.some(p => p.limit) ? 260 : 1200);
      link.pending = true;
      this.districts.set(key, link);
      this.ctx.waitUntil(this.exchange(key, group, viewers, link).catch(() => {
        // a broken stub must be replaced before the next exchange.
        link.stub = null;
      }).finally(() => {
        link.pending = false;
        if (!group.length) this.districts.delete(key);
        else if (link.busyUntil > Date.now()) this.schedule(Math.max(10, link.since + frameMs - Date.now()));
      }));
      if (link.busyUntil > now) delay = frameMs;
    }
    for (const entry of viewers.values()) {
      if (entry.seen.size && now - entry.synced > 2500) this.deliver(entry, [], now);
    }
    if (viewers.size || this.districts.size || !this.nextCount) this.schedule(delay);
    else if (this.clients.size) this.schedule(3000);
  }

  async count() {
    const seats = Array.from(this.clients.values(), ({ driver }) => [driver.id, driver.color]);
    const total = await this.presence().population(this.host, seats);
    for (const entry of this.clients.values()) {
      if (entry.total === total) continue;
      entry.total = total;
      send(entry.socket, { type: "population", total });
    }
  }

  async exchange(key, group, viewers, link) {
    link.stub ??= this.env.DHAKA_DISTRICTS.getByName(key, { locationHint });
    const { rows, peers } = await link.stub.exchange(this.host, group);
    const now = Date.now();
    for (const [id, ids] of rows) {
      const entry = viewers.get(id);
      if (!entry || !this.clients.has(entry.socket)) continue;
      const { driver } = entry;
      if (!driver.pose || home(driver.pose) !== key) continue;
      const visible = ids.map(id => peers.get(id)).filter(peer =>
        distanceSquared(driver, peer) <= exitRadius ** 2);
      if (this.deliver(entry, visible.slice(0, driver.limit), now)) link.busyUntil = now + 500;
    }
  }

  deliver(entry, visible, now) {
    const { socket, driver, seen } = entry;
    entry.synced = now;
    // keep the roster stable when two nearby cars trade places.
    const roster = driver.color + driver.name + "|" +
      visible.map(p => p.id + p.color + p.name).sort().join("|");
    if (roster !== entry.roster) {
      entry.roster = roster;
      const ids = new Set(visible.map(p => p.id));
      for (const id of seen.keys()) if (!ids.has(id)) seen.delete(id);
      send(socket, { type: "state", players: [publicInfo(driver), ...visible.map(publicInfo)] });
    }
    const poses = [];
    for (const [rank, peer] of visible.entries()) {
      const { id, pose, timestamp } = peer;
      const last = seen.get(id);
      if (last?.timestamp === timestamp) continue;
      // the closest eight get every frame. farther peers update less often.
      const distance = distanceSquared(driver, peer);
      const delay = distance > 165 ** 2 || rank >= 16 ? 240 : distance > 85 ** 2 || rank >= 8 ? 145 : 0;
      if (last && now - last.sent < delay) continue;
      seen.set(id, { timestamp, sent: now });
      poses.push({ id, pose, timestamp });
    }
    if (!poses.length) return;
    if (driver.frames) send(socket, { type: "frame", poses });
    else for (const pose of poses) send(socket, { type: "pose", ...pose });
    return true;
  }

  expired(socket, player, now) {
    if (player.refresh <= now) this.remove(socket, 4003, "refresh");
    else if (player.idle <= now) this.remove(socket, 4000, "idle");
    else return false;
    return true;
  }

  remove(socket, code = 1000, reason = "") {
    const entry = this.clients.get(socket);
    if (!entry) return;
    this.clients.delete(socket);
    if (this.accounts.get(entry.driver.account) === entry) this.accounts.delete(entry.driver.account);
    this.nextCount = 0;
    this.schedule(10);
    if (socket.readyState !== WebSocket.OPEN) return;
    // a plain leave or a browser close needs no notice.
    if (code === 1000) return socket.close(code, reason);
    // ask the browser to hang up first, then close from here after a grace period.
    // workerd (1.20250913) never releases the browser's tcp connection when a
    // hibernatable socket is closed from another request, such as the fetch that
    // seats a second tab or a forget. a client that waits for the server's fin,
    // as bun 1.4.5 does, then hangs in closing. a close the browser starts always
    // completes. the seat is already released, so late frames are ignored.
    send(socket, { type: "closed", code });
    // a restart inside the grace period must not seat this socket again.
    socket.serializeAttachment({ ended: true });
    setTimeout(() => {
      try {
        if (socket.readyState === WebSocket.OPEN) socket.close(code, reason);
      } catch {
        // already closed by the browser.
      }
    }, closeGraceMs);
  }

  // answer the browser's close frame. without the reply (workerd before the
  // web_socket_auto_reply_to_close default) the browser's tcp stays half-open.
  webSocketClose(socket, code, reason) {
    this.remove(socket);
    try {
      socket.close(code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000, reason);
    } catch {
      // the runtime already answered, or the relay started this close.
    }
  }
  webSocketError(socket) { this.remove(socket); }

  async alarm() {
    const now = Date.now();
    let next = Infinity;
    for (const [socket, entry] of this.clients) {
      const driver = entry.driver;
      if (!this.expired(socket, driver, now)) next = Math.min(next, driver.idle, driver.refresh);
    }
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
  }
}
