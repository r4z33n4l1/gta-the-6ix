import { line6 } from "./metro-line.js";
import { busRoutes } from "./bus-routes.js";
import { decks, lanes } from "./expressway-decks.js";
import { ghats } from "./noka-waters.js";

// the transit layer on the m map and the regional atlas: the elevated
// expressway, mrt line 6 with its stations, the bus routes with their stops
// and the ghats where a noka can be hired.
// view is the map's { X(z), Y(x), scale, w, h }: screen x from game z, y from x.

const EXPRESSWAY = "#f0a23a";

function stroke(ctx, view, points, width, colour, dash) {
  const { X, Y } = view;
  ctx.beginPath();
  for (const [i, [x, z]] of points.entries()) {
    if (i) ctx.lineTo(X(z), Y(x));
    else ctx.moveTo(X(z), Y(x));
  }
  ctx.setLineDash(dash ?? []);
  ctx.lineWidth = width;
  ctx.strokeStyle = colour;
  ctx.stroke();
}

export function drawTransitLayer(ctx, view) {
  const { X, Y, scale, w, h } = view;
  if (!(scale > 0)) return;
  ctx.save();
  ctx.lineJoin = ctx.lineCap = "round";
  const visible = (x, z) => {
    const u = X(z),
      v = Y(x);
    return u > -40 && v > -40 && u < (w ?? 4000) + 40 && v < (h ?? 4000) + 40;
  };
  // the expressway: a dark casing under an amber line.
  const ways = [...lanes.filter((l) => l.kind !== "bridge").map((l) => l.line), ...decks.filter((d) => d.points.length > 1).map((d) => d.points)];
  const width = Math.max(2.2, 9 * scale);
  for (const p of ways) stroke(ctx, view, p, width + 2.4, "#1a1206");
  for (const p of ways) stroke(ctx, view, p, width, EXPRESSWAY);
  // bus routes, thin and dashed, once the map is close enough to read them.
  if (scale > 0.08) {
    for (const r of busRoutes) stroke(ctx, view, r.path, Math.max(1.6, 3 * scale), r.colour, [6, 4]);
    for (const r of busRoutes)
      for (const st of r.stops) {
        const [x, z] = st.at;
        if (!visible(x, z)) continue;
        ctx.beginPath();
        ctx.arc(X(z), Y(x), Math.max(2.4, 3.2 * Math.min(1, scale * 2)), 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.setLineDash([]);
        ctx.strokeStyle = r.colour;
        ctx.stroke();
      }
  }
  // the noka ghats: a small hull in marigold, named when close.
  for (const g of ghats) {
    const [x, z] = g.berth;
    if (!visible(x, z)) continue;
    const u = X(z),
      v = Y(x),
      r = Math.max(4, 7 * Math.min(1, scale * 3));
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(u - r * 1.3, v - r * 0.3);
    ctx.quadraticCurveTo(u, v + r * 1.3, u + r * 1.3, v - r * 0.3);
    ctx.closePath();
    ctx.fillStyle = "#f4a923";
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#2a1a04";
    ctx.stroke();
    if (scale > 0.05) {
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#2a1a04";
      ctx.fillStyle = "#ffe7b8";
      ctx.strokeText("Noka · " + g.name.replace(/ (Noka )?Ghat$/, ""), u + r * 1.6, v);
      ctx.fillText("Noka · " + g.name.replace(/ (Noka )?Ghat$/, ""), u + r * 1.6, v);
    }
  }
  // mrt line 6 and its stations.
  stroke(ctx, view, line6.path, Math.max(3, 7 * scale) + 2.4, "#06190f");
  stroke(ctx, view, line6.path, Math.max(3, 7 * scale), line6.colour);
  ctx.setLineDash([]);
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const points = line6.path;
  const spans = [0];
  for (let i = 1; i < points.length; i++) spans.push(spans[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  for (const st of line6.stations) {
    let i = spans.findIndex((s) => s >= st.s);
    i = Math.max(1, i);
    const t = (st.s - spans[i - 1]) / (spans[i] - spans[i - 1] || 1);
    const x = points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
      z = points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t;
    if (!visible(x, z)) continue;
    ctx.beginPath();
    ctx.arc(X(z), Y(x), Math.max(3.5, 6 * Math.min(1, scale * 4)), 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = line6.colour;
    ctx.stroke();
    if (scale > 0.03) {
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#081523";
      ctx.fillStyle = "#d9f5e3";
      ctx.strokeText(st.name, X(z) + 9, Y(x));
      ctx.fillText(st.name, X(z) + 9, Y(x));
    }
  }
  ctx.restore();
}
