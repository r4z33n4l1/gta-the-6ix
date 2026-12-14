import { carriageways } from "./carriageways.js";
import { approaches } from "./gardiner.js";
import { place } from "./location.js";
import { mobile } from "./mobile.js";
// local x is south, local z is west. every view of the map faces north.
import { eventColor } from "./events.js";
import { spatialGrid } from "./spatial.js";
import { flightChart } from "./flight-deck.js";
import { shortName as abbreviate, eaton } from "./routes.js";
const landmarks = place.landmarks ?? [
  [...eaton, "Eaton Centre"],
  [-209, -357, "CN Tower"],
  [-92, -192, "Rogers Centre"],
  [-53.11, -1179.74, "Island ferry"],
  ...approaches.map(({ x, z, name }) => [x, z, name]),
  [-1118.77, -2557.4, "Distillery"],
  [-1568.6, 854.67, "Kensington"],
  [-3020.84, 183.1, "ROM"],
  [-2508.92, 36, "Queen’s Park"],
  [-2200.4, 439.2, "U of T"],
  [-897.44, -1640.67, "St. Lawrence"],
];

const INSET_MS = 50;

// horizontal metres in the corner map and the driver's gps. keep low-speed
// manoeuvres steady, then ease into a wider view between 10 and 150 km/h.
function drivingSpan(speed) {
  const t = Math.max(0, Math.min(1, (Math.abs(speed) * 3.6 - 10) / 140));
  return 180 + 480 * t * t * (3 - 2 * t);
}

export function navigation(button, district, region) {
  const {
    roads,
    buildings,
    water = [],
    parks = [],
    bounds: [north, east, south, west],
  } = district;
  const width = west - east,
    height = south - north;
  const atlas = document.createElement("canvas");
  const density = Math.min(2, (mobile ? 1920 : 3200) / Math.max(width, height));
  atlas.width = Math.ceil(width * density);
  atlas.height = Math.ceil(height * density);
  // the inset uses one bitmap. when pixels become visible, redraw only the
  // shapes covering the viewport at the actual screen resolution.
  const layers = [
    [parks, "#244b43"],
    [buildings, "#2b3c4d"],
    [water, "#174968"],
    [roads, "#8396a6"],
  ];
  function visible(shapes, camera, w, h) {
    if (!camera) return shapes;
    if (!shapes.length) return [];
    let cells = index.get(shapes);
    if (!cells) {
      cells = spatialGrid(200);
      for (const shape of shapes) {
        let n = Infinity,
          e = Infinity,
          s = -Infinity,
          west = -Infinity;
        for (const [x, z] of shape.points ?? shape) {
          n = Math.min(n, x);
          s = Math.max(s, x);
          e = Math.min(e, z);
          west = Math.max(west, z);
        }
        const pad = shape.width ?? 0;
        cells.add(n - pad, e - pad, s + pad, west + pad, shape);
      }
      index.set(shapes, cells);
    }
    const nw = camera.point(0, 0),
      se = camera.point(w, h);
    return new Set(cells.overlap(nw.x, se.z, se.x, nw.z));
  }
  const index = new Map();
  function surface(pen, camera, w, h) {
    function path(points) {
      pen.beginPath();
      for (const [x, z] of points) pen.lineTo(-z, x);
    }
    pen.fillStyle = "#142334";
    pen.fillRect(-west, north, width, height);
    pen.lineJoin = pen.lineCap = "round";
    for (const [shapes, ink] of layers) {
      pen.fillStyle = pen.strokeStyle = ink;
      for (const shape of visible(shapes, camera, w, h)) {
        if (shape.points) {
          path(shape.points);
          pen.lineWidth = shape.width;
          pen.stroke();
        } else {
          path(shape);
          pen.fill();
        }
      }
    }
    if (place.flight && !place.regional) {
      for (const lane of carriageways) {
        path(lane);
        pen.lineWidth = 10;
        pen.strokeStyle = "#172435";
        pen.stroke();
        pen.lineWidth = 6;
        pen.strokeStyle = "#d8ab61";
        pen.stroke();
      }
    }
  }
  const pen = atlas.getContext("2d");
  pen.setTransform(density, 0, 0, density, density * west, -density * north);
  surface(pen);
  const streets = new Map(),
    nearby = spatialGrid(64);
  for (const road of roads) {
    for (let i = 1; i < road.points.length; i++) {
      const [x, z] = road.points[i - 1],
        [x1, z1] = road.points[i];
      const dx = x1 - x,
        dz = z1 - z;
      if (!dx && !dz) continue;
      const segment = { x, z, dx, dz, square: dx * dx + dz * dz, name: abbreviate(road.name) };
      if (!streets.has(segment.name)) streets.set(segment.name, []);
      streets.get(segment.name).push(segment);
      nearby.add(
        Math.min(x, x1) - 32,
        Math.min(z, z1) - 32,
        Math.max(x, x1) + 32,
        Math.max(z, z1) + 32,
        segment,
      );
    }
  }
  function street(pose) {
    if (pose.carriageway && !place.regional) return approaches[pose.carriageway - 1].name;
    let best = Infinity,
      label = place.district;
    for (const { x, z, dx, dz, square, name } of nearby.at(pose.x, pose.z)) {
      const t = Math.max(0, Math.min(1, ((pose.x - x) * dx + (pose.z - z) * dz) / square));
      const d = (x + t * dx - pose.x) ** 2 + (z + t * dz - pose.z) ** 2;
      if (d < best && d < 32 ** 2) {
        best = d;
        label = name;
      }
    }
    return label;
  }
  const canvas = button.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const address = button.querySelector(".street");
  let last;
  let transform;
  // the corner map repaints at about 20 hz; frames in between keep the last
  // picture and carry their time into the next zoom step.
  let skipped = 0;
  // reading clientWidth mid-frame forces a layout after each hud change. the
  // corner map takes its size from the last layout instead; the open map,
  // which pans and zooms, still reads it directly.
  let size = null;
  if (globalThis.ResizeObserver) {
    new ResizeObserver(() => {
      size = [canvas.clientWidth, canvas.clientHeight];
      draw.resized?.();
    }).observe(canvas);
  }
  const targets = [],
    pins = [];
  function draw(pose, nav, dt) {
    const full = button.getAttribute("aria-expanded") === "true";
    if (!full && last && !last.full && performance.now() - last.at < INSET_MS) {
      skipped += dt;
      return true;
    }
    dt += skipped;
    skipped = 0;
    const [w, h] = full || !size ? [canvas.clientWidth, canvas.clientHeight] : size;
    if (!w || !h) return false;

    const explorer = full ? draw.explorer : null;
    const camera = explorer?.camera;
    const regionalRoute = explorer?.route;
    const revision = explorer?.revision;
    const target = full ? width : pose.walking ? 118 : drivingSpan(pose.speed);
    let span = target;
    if (!full && !pose.walking && last && !last.full && !last.walking && pose.ticks >= last.ticks) {
      // widen promptly under power and keep the next turn in view while braking.
      const rate = target > last.span ? 3.6 : 2.4;
      span += (last.span - target) * Math.exp(-rate * dt);
      if (Math.abs(span - target) < 0.3) span = target;
    }
    const zooming = span !== target;
    if (
      last &&
      last.span === span &&
      last.revision === revision &&
      last.regionalRoute === regionalRoute &&
      last.route === nav.route &&
      last.pins === nav.pins &&
      last.selected === nav.selected &&
      !nav.rivals &&
      !last.rivals &&
      !nav.peers?.length &&
      !last.peers?.length &&
      last.gate === nav.next &&
      w === last.w &&
      h === last.h &&
      full === last.full &&
      pose.walking === last.walking &&
      Math.hypot(pose.x - last.x, pose.z - last.z) < 0.15 &&
      Math.abs(pose.heading - last.heading) < 0.01
    )
      return zooming;
    last = {
      ...pose,
      at: performance.now(),
      span,
      revision,
      regionalRoute,
      w,
      h,
      full,
      route: nav.route,
      gate: nav.next,
      pins: nav.pins,
      selected: nav.selected,
      rivals: nav.rivals,
      peers: nav.peers,
    };
    if (full && nav.selected) {
      const route = nav.selected.route;
      nav = { ...nav, route, along: 0, goal: route.at(route.length), next: null };
    }
    const label = street(pose);
    if (address.textContent !== label) address.textContent = label;
    const dpr = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const scale = camera?.scale ?? (full ? Math.min((w - 20) / width, (h - 20) / height) : w / span);
    const detail = !camera || scale >= camera.fitScale(district.bounds) * 0.58;
    const left = camera ? camera.X(west) : full ? (w - width * scale) / 2 : w / 2 - (west - pose.z) * scale;
    const top = camera ? camera.Y(north) : full ? (h - height * scale) / 2 : h / 2 - (pose.x - north) * scale;
    transform = { left, top, scale };
    const X = (z) => left + (west - z) * scale,
      Y = (x) => top + (x - north) * scale;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0a111c";
    ctx.fillRect(0, 0, w, h);
    explorer?.base(ctx, { w, h, scale, X, Y }, detail);
    if (detail) {
      if (camera && scale * dpr > density * 1.25) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, width * scale, height * scale);
        ctx.clip();
        ctx.translate(X(0), Y(0));
        ctx.scale(scale, scale);
        surface(ctx, camera, w, h);
        ctx.restore();
      } else {
        // copy only the part of the district bitmap that lands on the canvas.
        const across = width * scale,
          down = height * scale;
        const x0 = Math.max(0, left),
          y0 = Math.max(0, top),
          x1 = Math.min(w, left + across),
          y1 = Math.min(h, top + down);
        if (x1 > x0 && y1 > y0) {
          const kx = atlas.width / across,
            ky = atlas.height / down;
          ctx.drawImage(atlas, (x0 - left) * kx, (y0 - top) * ky, (x1 - x0) * kx, (y1 - y0) * ky, x0, y0, x1 - x0, y1 - y0);
        }
      }
      ctx.strokeStyle = "#eebd80";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(left, top, width * scale, height * scale);
      ctx.setLineDash([]);
    }
    ctx.lineJoin = "round";
    ctx.textAlign = "center";
    if (regionalRoute) {
      ctx.beginPath();
      for (const [x, z] of regionalRoute.points) ctx.lineTo(X(z), Y(x));
      ctx.strokeStyle = "#071a2c";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = "#6affd5";
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (nav.route && detail) {
      const { points, lengths } = nav.route;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.beginPath();
      const [ax, az] = nav.route.at(nav.along);
      ctx.moveTo(X(az), Y(ax));
      for (let j = 1; j < points.length; j++) {
        if (lengths[j] < nav.along) continue;
        ctx.lineTo(X(points[j][1]), Y(points[j][0]));
        if (!full && lengths[j] - nav.along > Math.max(450, span)) break;
      }
      ctx.strokeStyle = "#0d3344";
      ctx.lineWidth = full ? 6 : 5;
      ctx.stroke();
      ctx.strokeStyle = full && nav.selected ? eventColor(nav.selected) : "#61f3da";
      ctx.lineWidth = full ? 3.5 : 3;
      ctx.stroke();
      for (const goal of [nav.goal, nav.next]) {
        if (!goal) continue;
        ctx.fillStyle = goal === nav.goal ? "#ffc053" : "#49dfc8";
        ctx.beginPath();
        ctx.arc(X(goal[1]), Y(goal[0]), 5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.strokeStyle = "#fcfefa";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    function labelAt(text, x, y, colour) {
      ctx.fillStyle = colour;
      ctx.strokeStyle = "#0b1726";
      ctx.lineWidth = 3;
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    }
    const avoid = [];
    if (full && detail && (scale > 0.5 || (w > 490 && h > 390))) {
      ctx.font = "500 12px system-ui";
      const major = place.streets ?? [
        "Bloor St W",
        "College St",
        "Bathurst St",
        "Queen St E",
        "Yonge St",
        "Dundas St W",
        "Queen St W",
        "Bay St",
        "University Ave",
        "King St W",
        "Church St",
        "Front St W",
        "Queens Quay W",
        "Bremner Blvd",
        "Spadina Ave",
        "Lake Shore Blvd W",
        "Lower Simcoe St",
        "Rees St",
        "York St",
        "Blue Jays Way",
        "Harbour St",
      ];
      const names = new Set(major);
      if (camera && scale > 0.5) {
        const nw = camera.point(0, 0),
          se = camera.point(w, h);
        for (const s of nearby.overlap(nw.x, se.z, se.x, nw.z)) if (s.name) names.add(s.name);
      }
      for (const name of names) {
        const road = (streets.get(name) ?? []).filter(
          (s) => X(s.z) > 72 && X(s.z) < w - 72 && Y(s.x) > 35 && Y(s.x) < h - 32,
        );
        road.sort((a, b) => b.square - a.square);
        for (const { x, z, dz, dx } of road) {
          const px = X(z + dz * 0.5),
            py = Y(x + dx * 0.5);
          if (
            px < 76 ||
            px > w - 76 ||
            py < 18 ||
            py > h - 22 ||
            landmarks.some(([u, v]) => Math.abs(X(v) - px) < 95 && Math.abs(Y(u) - py) < 24) ||
            avoid.some(([u, v]) => Math.abs(px - u) < 105 && Math.abs(py - v) < 32)
          )
            continue;
          avoid.push([px, py]);
          labelAt(name, px, py, "#e1ebf4");
          break;
        }
      }
    }
    targets.length = 0;
    for (const [x, z, title] of landmarks) {
      if (!detail || X(z) < 0 || X(z) > w || Y(x) < 0 || Y(x) > h) continue;
      ctx.beginPath();
      ctx.arc(X(z), Y(x), 3, 0, Math.PI * 2);
      ctx.fillStyle = "#ffcf79";
      ctx.fill();
      if (full) {
        ctx.font = w < 480 ? "600 11px system-ui" : "600 12px system-ui";
        const half = ctx.measureText(title).width / 2;
        const px = Math.max(half + 6, Math.min(w - half - 6, X(z)));
        const below = title === "Rogers Centre" || (w < 520 && ["U of T", "St. Lawrence"].includes(title));
        const py = Y(x) + (below ? 17 : -10);
        targets.push({ px, py, half, x, z, title });
        labelAt(title, px, py, "#ffdc97");
      }
    }

    pins.length = 0;
    for (const course of (full ? nav.pins : nav.events) || []) {
      const i = nav.events.indexOf(course);
      const { x, z } = course.grid;
      const u = X(z),
        v = Y(x),
        selected = nav.selected === course;
      const color = eventColor(course);
      if (!full) {
        if (nav.rivals || u < 0 || u > w || v < 0 || v > h || Math.hypot(u - w / 2, v - h / 2) < 14) continue;
        circle(u, v, 4, color);
        continue;
      }
      if (!detail || u < 0 || u > w || v < 0 || v > h) continue;
      const radius = w < 500 ? 10 : 13;
      // find a clear label position without losing the geographic start point.
      let px = u,
        py = v;
      search: for (let d = 0; d <= 84; d += 7) {
        for (let a = 0; a < 16; a++) {
          const angle = (a * Math.PI) / 8;
          px = u + Math.cos(angle) * d;
          py = v + Math.sin(angle) * d;
          if (px < radius + 3 || py < radius + 3 || px > w - radius - 3 || py > h - radius - 3) continue;
          if (explorer && px > w - 60 - radius && py < 185 + radius) continue;
          if (Math.hypot(px - X(pose.z), py - Y(pose.x)) < radius + 13) continue;
          if (pins.some((p) => Math.hypot(p.px - px, p.py - py) < radius * 2 + 6)) continue;
          if (
            targets.some(
              (t) =>
                (Math.abs(px - t.px) < t.half + radius + 1 && Math.abs(py - t.py + 4) < radius + 7) ||
                Math.hypot(px - X(t.z), py - Y(t.x)) < radius + 5,
            )
          )
            continue;
          if (
            d < 53 &&
            avoid.some(([xx, yy]) => Math.abs(xx - px) < 50 && Math.abs(yy - py + 4) < radius + 6)
          )
            continue;
          break search;
        }
      }
      pins.push({ px, py, radius, event: course });
      ctx.save();
      if (nav.selected && !selected) ctx.globalAlpha = 0.47;
      if (Math.hypot(px - u, py - v) > radius) {
        ctx.beginPath();
        ctx.moveTo(u, v);
        ctx.lineTo(px, py);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        circle(u, v, 3, color);
      }
      if (selected) circle(px, py, radius + 3, "#fff");
      circle(px, py, radius, color);
      ctx.fillStyle = "#092035";
      ctx.font = "bold " + (w < 500 ? 10 : 12) + "px system-ui";
      ctx.fillText(String(i + 1).padStart(2, "0"), px, py + 4);
      ctx.restore();
    }
    function circle(x, y, r, color) {
      ctx.fillStyle = color;
      ctx.strokeStyle = "#071320";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const rival of nav.rivals || []) circle(X(rival.z), Y(rival.x), 4.5, rival.color);
    // other online players, in their paint. a room friend away from the street
    // (paused or flying) has no position and is not drawn.
    for (const peer of nav.peers || []) {
      const u = X(peer.z),
        v = Y(peer.x);
      if (u < -8 || u > w + 8 || v < -8 || v > h + 8) continue;
      ctx.save();
      ctx.globalAlpha = peer.faded ? 0.55 : 1;
      // a ring sets players apart from route nodes: gold for room friends.
      circle(u, v, full ? 8.5 : 7, peer.friend ? "#f4d38a" : "#fff");
      circle(u, v, full ? 6 : 5, peer.color);
      if (full && peer.name) {
        ctx.font = "600 11px system-ui";
        labelAt(peer.name, u, v - 11, "#f7eed8");
      }
      ctx.restore();
    }
    if (pose.walking) {
      const px = X(pose.carZ),
        py = Y(pose.carX);
      ctx.strokeStyle = "#ffdc97";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(X(pose.z), Y(pose.x));
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffdc97";
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      if (Math.hypot(px - X(pose.z), py - Y(pose.x)) > 24) {
        ctx.font = "600 12px system-ui";
        labelAt("Car", px, py - 10, "#ffdc97");
      }
    }
    ctx.save();
    ctx.translate(X(pose.z), Y(pose.x));
    ctx.rotate(pose.heading);
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-8, -8);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#051321";
    ctx.stroke();
    ctx.fillStyle = "#6dffe0";
    ctx.fill();
    ctx.restore();
    const mark = !explorer && northLetter(dpr);
    if (explorer) explorer.paint(ctx);
    else if (mark) ctx.drawImage(mark, w - 17 - 12, 19 - 16, 24, 24);
    else {
      ctx.font = "bold 11px system-ui";
      labelAt("N", w - 17, 19, "#fff");
    }
    return zooming;
  }
  // the corner map's north mark, lettered once. setting a canvas font or drawing
  // text on the page's canvas makes chrome recompute the page's style mid-frame,
  // which cost more than the rest of the corner map together.
  let northMark;
  function northLetter(dpr) {
    if (northMark?.dpr === dpr) return northMark.canvas;
    if (!globalThis.document) return null;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.round(24 * dpr);
    const pen = canvas.getContext("2d");
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.font = "bold 11px system-ui";
    pen.textAlign = "center";
    pen.lineJoin = "round";
    pen.fillStyle = "#fff";
    pen.strokeStyle = "#0b1726";
    pen.lineWidth = 3;
    pen.strokeText("N", 12, 16);
    pen.fillText("N", 12, 16);
    northMark = { dpr, canvas };
    return canvas;
  }
  draw.location = (cx, cy) => {
    if (!transform) return null;
    const { left, top, scale } = transform;
    const rect = canvas.getBoundingClientRect();
    for (const { px, py, radius, event } of pins)
      if (Math.hypot(cx - rect.left - px, cy - rect.top - py) <= radius + 2) return { event };
    for (const { px, py, half, x, z, title } of targets) {
      const dx = cx - rect.left,
        dy = cy - rect.top;
      if (
        (Math.abs(dx - px) < half + 2 && Math.abs(dy - py + 4) < 8) ||
        Math.hypot(dx - left - (west - z) * scale, dy - top - (x - north) * scale) < 6
      )
        return { point: [x, z], name: title };
    }
    const x = (cy - rect.top - top) / scale + north,
      z = west - (cx - rect.left - left) / scale;
    if (x < north || x > south || z < east || z > west) return null;
    return { point: [x, z], name: "Waypoint" };
  };
  let chart;
  draw.flight = (p) => {
    const fromGround = Boolean(last);
    last = null;
    chart ??= flightChart(button, atlas, district.bounds, region);
    chart(p, fromGround, draw.explorer);
  };
  return draw;
}
