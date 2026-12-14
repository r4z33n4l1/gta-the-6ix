"""Dhaka streetscape for the whole district.

Everything here is derived from the survey (OpenStreetMap, (c) OpenStreetMap
contributors, ODbL) and placed by rule. Nothing reads imagery.

- Medians. OSM maps the divided avenues (Gulshan Avenue, Kemal Ataturk
  Avenue, Banani Road 11, the Gulshan 1 approaches) as paired one-way ways.
  The district closes the gap between a pair into one slab of asphalt; here
  the gap comes back as a raised, kerbed and planted median. Wide ones carry
  a clipped hedge and trees, narrow ones a low bed and a steel median fence.
  Each median gets collision circles along its spine.
- Railings. Median fences, yellow pedestrian guard rails on the footpaths
  approaching Gulshan 1 and Gulshan 2, and a tube rail along the top of the
  Gulshan Lake Park pond's bank.
- Street trees. Rows of rain trees, krishnachura (flame trees) and palms
  along the hero streets' footpaths, their medians and the lake edges, kept
  off junctions, building fronts and shop frontages.
- Junctions. Yellow box hatching, corner bollards, a traffic police box and
  median-nose delineators at Gulshan 1 and Gulshan 2.
- Foot overbridges where OSM maps them (footway, bridge=yes, layer >= 1).
- The park pond: its water sits low between steep planted banks.

Survey metres: x south, y east (Blender axes). The deck's world is (x, -y).
The deck instancing lives in deck/streetscape.js and reads
deck/streetscape.json, which build() writes.
"""

import json
import math
import random
from collections import defaultdict

from shapely import LineString, Point, Polygon, STRtree, box, prepare, union_all

try:  # staged beside this file as scene/geography/facades.py
    from geography import facades
except ImportError:  # the source tree
    import facades

# the streetscape covers the whole district now (it used to be one box).
HIFI = box(-1e6, -1e6, 1e6, 1e6)
# ponds that sit low between banks need a landmark model's sloped bank; none here.
PONDS = Polygon()
# the park pond's water level, below the lawn at 0.
POND_LEVEL = -2.1
# the pond bank: from the water's edge it falls this far over BANK metres.
BANK, BANK_DROP = 3.6, 2.75

# median kinds by the kerb-to-kerb gap between a pair of carriageways (metres).
FENCE_GAP = 0.55  # narrower than this, the carriageways simply touch
HEDGE_GAP = 2.2  # at least this wide, a clipped hedge; narrower, a fence
TREE_GAP = 2.6  # at least this wide, trees too
MAX_GAP = 9.0
KERB = 0.32  # the median kerb's top above the road

# tree species, as deck/trees.js draws them.
GENERIC, RAIN, PALM, FLAME = 0, 1, 2, 3
# an old rain tree, its crown wide enough to close over the footpath (deck/trees.js).
BIG_RAIN = 4

# the hero streets: (name, survey box or None). road 11 means banani's.
HERO = {
    "Gulshan Avenue": None,
    "Kamal Ataturk Avenue": None,
    "Road 11": box(-1300, -1750, -950, -450),
    "Bir Uttam Mir Shawkat Sarak": None,
    "Bir Uttam A. K. Khandakar Road": None,
    "Bir Uttam Rafiqul Islam Avenue": None,
    "Gulshan Badda Link Road": None,
    "Felani Avenue": None,
}
# footpath rows: species weights and spacing in metres, per street.
ROWS = {
    # a closed canopy of big rain trees over gulshan avenue's footpaths.
    "Gulshan Avenue": (((BIG_RAIN, 6), (RAIN, 2), (FLAME, 2)), 7.5),
    "Kamal Ataturk Avenue": (((RAIN, 5), (FLAME, 3), (PALM, 1), (GENERIC, 1)), 10),
    "Road 11": (((GENERIC, 4), (FLAME, 3), (RAIN, 2)), 9),
}
DEFAULT_ROW = (((RAIN, 4), (FLAME, 3), (GENERIC, 3)), 12)
MEDIAN_TREES = ((FLAME, 4), (PALM, 3), (GENERIC, 3))

# junction centres (survey metres) and the radius of their yellow box.
JUNCTIONS = {
    "gulshan-1": ((14.0, -1.0), 15.0),
    "gulshan-2": ((-1581.0, -262.0), 16.5),
}
# junctions whose own landmark model dresses its median noses: none here.
M5_NOSES = ()

# foot overbridges: openstreetmap ways (footway, bridge=yes, layer >= 1) in the
# district, [latitude, longitude], from the 2026-12-12 snapshot.
OVERBRIDGES = {
    "Mohakhali Foot Over Bridge": [
        [[23.780841, 90.404467], [23.780677, 90.404446], [23.780661, 90.404427]],  # 35216688
        [[23.780858, 90.404453], [23.780841, 90.404467], [23.780855, 90.404485]],  # 1103287742
        [[23.780659, 90.404462], [23.780677, 90.404446]],  # 1159399357
    ],
    "Banani Foot Over Bridge": [
        [[23.791508, 90.400657], [23.791697, 90.400719]],  # 638925232
        [[23.791898, 90.400384], [23.791739, 90.400383]],  # 1147746538
        [[23.791531, 90.400329], [23.791739, 90.400383]],  # 1147746539
        [[23.791697, 90.400719], [23.791739, 90.400383]],  # 1147746540
        [[23.791845, 90.400702], [23.791697, 90.400719]],  # 1147746541
    ],
    "Airport Road Foot Over Bridge": [[[23.793789, 90.40076], [23.793761, 90.401053]]],  # 35323851
    "North Badda Overbridge": [[[23.785965, 90.425523], [23.78599, 90.425732]]],  # 635415430
    "Middle Badda Overbridge": [[[23.777899, 90.425627], [23.77791, 90.425811]]],  # 636036323
}
OVERBRIDGE_DECK = 5.9

ORIGIN = (23.7806, 90.4168)


def survey(lat, lon):
    return ((ORIGIN[0] - lat) * 111100, (lon - ORIGIN[1]) * 101900)


def _weighted(rng, options):
    total = sum(w for _, w in options)
    r = rng.random() * total
    for value, weight in options:
        r -= weight
        if r <= 0:
            return value
    return options[-1][0]


def _unit(dx, dy):
    d = math.hypot(dx, dy) or 1
    return dx / d, dy / d


def _tangent(line, s, span=1.5):
    a = line.interpolate(max(0, s - span))
    b = line.interpolate(min(line.length, s + span))
    return _unit(b.x - a.x, b.y - a.y)


# any other road at least this wide gets footpath tree rows too.
ROW_WIDTH = 9.0


def hero(name, geometry, width=0):
    if name not in HERO:
        return width >= ROW_WIDTH
    where = HERO[name]
    return where is None or where.intersects(geometry) or width >= ROW_WIDTH


# ------------------------------------------------------------------- the pond

_SUNK = {}


def sunken(city):
    """the park ponds: water mostly inside a mapped park in PONDS. their
    water sits at POND_LEVEL between steep banks (editions/layout.py draws it)."""
    if "pond" not in _SUNK:
        ponds = []
        for water in city.parts(city.lake):
            if not PONDS.contains(water.representative_point()) or not 1500 < water.area < 60000:
                continue
            if water.intersection(city.parks).area >= 0.6 * water.area:
                ponds.append(water)
        _SUNK["pond"] = union_all(ponds) if ponds else Polygon()
    return _SUNK["pond"]


# ---------------------------------------------------------------- the medians


def _pair_strips(a, wa, b, wb, step=2.0):
    """quads between the facing kerbs of two antiparallel carriageways, and the
    spine points (centre, gap) between them."""
    quads, spine = [], []
    previous = None
    s = 0.0
    while s <= a.length:
        p = a.interpolate(s)
        t = b.project(p)
        ok = 0.4 < t < b.length - 0.4
        if ok:
            q = b.interpolate(t)
            ux, uy = _unit(q.x - p.x, q.y - p.y)
            ta, tb = _tangent(a, s), _tangent(b, t)
            d = p.distance(q)
            gap = d - (wa + wb) / 2
            ok = (
                ta[0] * tb[0] + ta[1] * tb[1] < -0.85
                and abs(ux * ta[0] + uy * ta[1]) < 0.35
                and FENCE_GAP <= gap <= MAX_GAP
            )
        if ok:
            ea = (p.x + ux * wa / 2, p.y + uy * wa / 2)
            eb = (q.x - ux * wb / 2, q.y - uy * wb / 2)
            current = (ea, eb)
            spine.append((((ea[0] + eb[0]) / 2, (ea[1] + eb[1]) / 2), gap, ta))
            if previous:
                ring = Polygon([previous[0], current[0], current[1], previous[1]])
                if ring.is_valid and ring.area > 0.05:
                    quads.append(ring)
            previous = current
        else:
            previous = None
        s += step
    return quads, spine


def medians(city):
    """(polygon of every median, spine points [(xy, gap, tangent)]) in the district."""
    groups = defaultdict(list)
    for name, width, one, line in city.roads:
        if one and name and HIFI.intersects(line):
            groups[name].append((width, line))
    quads, spine = [], []
    for name, lines in groups.items():
        for i, (wa, a) in enumerate(lines):
            for wb, b in lines[i + 1 :]:
                if a.distance(b) > MAX_GAP + (wa + wb) / 2:
                    continue
                q, s = _pair_strips(a, wa, b, wb)
                quads += q
                spine += s
    if not quads:
        return Polygon(), []
    # cross streets and turning pockets cut the median; slivers go.
    shape = union_all(quads).buffer(0.02).intersection(HIFI)
    shape = shape.difference(city.roadway.buffer(0.12, quad_segs=2))
    # nothing of the street stands on the ground under a raised road deck.
    deck = getattr(city, "deck_zone", None)
    if deck is not None and not deck.is_empty:
        shape = shape.difference(deck)
    shape = shape.buffer(-0.25, quad_segs=2).buffer(0.25, quad_segs=2)
    keep = [p for p in city.parts(shape) if p.area > 6 and p.length > 10]
    shape = union_all(keep) if keep else Polygon()
    spine = [item for item in spine if shape.contains(Point(item[0]))]
    return shape.simplify(0.05), spine


# --------------------------------------------------------- drawing, collision

STATE = {"rows": []}


def _kerb(b, shape):
    """a painted concrete kerb, a planted bed and, where wide, a clipped hedge."""
    b.edges("concrete", shape, 0.1, KERB)
    bed = shape.buffer(-0.22, join_style="mitre")
    b.surface("concrete", shape.difference(bed), KERB, 2)
    if bed.is_empty:
        return
    b.surface("grass", bed, KERB - 0.03, 3)


def _hedge(b, shape):
    hedge = shape.buffer(-0.5, join_style="round").simplify(0.1)
    if hedge.is_empty:
        return
    b.edges("hedge", hedge, KERB - 0.03, 0.95, 2)
    b.surface("hedge", hedge, 0.95, 2)


def _yellow_box(b, centre, radius, city):
    """the junction's yellow box: an outline and diagonal hatching on the asphalt."""
    region = city.asphalt.intersection(Point(centre).buffer(radius, quad_segs=8)).buffer(-0.9)
    if region.is_empty:
        return
    lines = []
    for ring in city.parts(region):
        lines.append(LineString(ring.exterior.coords))
    cx, cy = centre
    r = radius
    for sign in (1, -1):
        k = -2 * r
        while k <= 2 * r:
            lines.append(LineString([(cx - r + k, cy - sign * r), (cx + r + k, cy + sign * r)]))
            k += 3.2
    for line in lines:
        for piece in city.parts(region.intersection(line) if line.length > 0 else line, LineString):
            b.paint(piece, 0, 0.14, "yellow", 0.021)


def _kerb_runs(city, centre, inner, outer):
    """the footpath's kerb line in an annulus around a junction, as lines 0.35 m
    in from the asphalt, broken at every junction node and its zebra."""
    near = Point(centre).buffer(outer + 6)
    annulus = Point(centre).buffer(outer).difference(Point(centre).buffer(inner))
    cuts = []
    for xy, widths in city.junctions.items():
        if Point(xy).distance(Point(centre)) < outer + 20:
            cuts.append(Point(xy).buffer(max(widths.values()) / 2 + 6.5))
    holes = union_all(cuts) if cuts else Polygon()
    kerb = city.asphalt.intersection(near).buffer(0.35, quad_segs=2).boundary
    runs = kerb.intersection(annulus).difference(holes)
    walk = city.walk.intersection(near).buffer(0.1)
    return [r for r in city.parts(runs, LineString) if r.length > 4 and walk.contains(r)]


def _rail(out, kind, line, city, spacing=1.3, radius=0.18):
    pts = [city.local(p) for p in line.coords]
    if len(pts) >= 2:
        out["rails"].append({"kind": kind, "points": pts})
        s = 0.0
        while s <= line.length:
            p = line.interpolate(s)
            city.add_obstacle((p.x, p.y), radius)
            s += spacing


def _ring_run(points, keep):
    """runs of consecutive ring points that pass keep()."""
    runs, run = [], []
    for p in points:
        if keep(p):
            run.append(p)
        else:
            if len(run) >= 2:
                runs.append(run)
            run = []
    if len(run) >= 2:
        runs.append(run)
    return runs


def build(b, city, kit=None):
    """draw the medians and junction paint into the district, collide with them,
    queue the street tree rows and write deck/streetscape.json."""
    rng = random.Random(1971)
    out = {
        "about": "Dhaka streetscape, the whole district (scene/dhaka/streetscape.py). World metres, x south, z west.",
        "rails": [],
        "items": [],
        "shrubs": [],
        "bridges": [],
        "wires": [],
        "drops": [],
    }
    shape, spine = medians(city)
    # the median is no longer road: streets() draws the asphalt with this hole,
    # a kerb face and rim around it, and trees and lamps may stand on it.
    city.asphalt = city.asphalt.difference(shape)
    centres = {k: Point(c) for k, (c, _) in JUNCTIONS.items()}
    gaps = STRtree([Point(p) for p, _, _ in spine]) if spine else None

    def gap_at(part):
        if gaps is None:
            return 0
        hits = gaps.query(part)
        return max((spine[i][1] for i in hits), default=2 * part.area / max(part.length, 1))

    rows = STATE["rows"] = []
    for part in city.parts(shape):  # medians stay off deck ground (medians())
        gap = gap_at(part)
        _kerb(b, part)
        near_m5 = any(part.distance(centres[k]) < 45 for k in M5_NOSES)
        if gap >= HEDGE_GAP and not near_m5:
            _hedge(b, part)
    # collision and planting along each spine point.
    last = None
    for (x, y), gap, (tx, ty) in spine:
        p = Point(x, y)
        if last is not None and p.distance(last) < 1.5:
            continue
        last = p
        city.add_obstacle((x, y), max(0.25, min(gap / 2 - 0.1, 1.0)))
    # median fences on the narrow medians; shrubs in their beds.
    fence = [item for item in spine if item[1] < HEDGE_GAP]
    if fence:
        lines = []
        run = []
        for item in fence:
            if run and Point(run[-1][0]).distance(Point(item[0])) > 3.5:
                lines.append(run)
                run = []
            run.append(item)
        lines.append(run)
        for run in lines:
            if len(run) < 3:
                continue
            line = LineString([p for p, _, _ in run])
            for piece in city.parts(line.intersection(shape.buffer(-0.05)), LineString):
                if piece.length > 3:
                    out["rails"].append({"kind": "median", "points": [city.local(q) for q in piece.coords]})
                    # clipped hedge either side of the fence, as deep as the bed allows:
                    # a block 1.95 m long every 1.8 m, so the rows run unbroken.
                    gap = min(g for _, g, _ in run)
                    depth = min(0.62, (gap - 2 * 0.22 - 0.1) / 2 - 0.04)
                    sides = (-1, 1) if depth >= 0.22 else (1,)
                    depth = max(depth, 0.3) if len(sides) == 2 else min(0.45, max(0.3, gap - 0.6))
                    s = 0.9
                    while s < piece.length:
                        q = piece.interpolate(s)
                        n = _tangent(piece, s)
                        angle = math.atan2(-n[1], n[0])  # world (x, -y) heading of the median
                        for side in sides:
                            off = side * (0.05 + depth / 2)
                            x, z = city.local((q.x - n[1] * off, q.y + n[0] * off))
                            out["shrubs"].append([round(x, 2), KERB - 0.03, round(z, 2), 2, round(angle, 3), round(depth, 2)])
                        s += 1.8
    # trees on the wide medians: one every ~11 m, species by street.
    for part in city.parts(shape):
        if gap_at(part) < TREE_GAP or any(part.distance(centres[k]) < 30 for k in centres):
            continue
        hits = [spine[i] for i in gaps.query(part)] if gaps is not None else []
        hits = [h for h in hits if h[1] >= TREE_GAP and part.buffer(-1.0).contains(Point(h[0]))]
        last = None
        for (x, y), gap, _ in hits:
            p = Point(x, y)
            if last is not None and p.distance(last) < 11:
                continue
            last = p
            rows.append(((x, y), 7, _weighted(rng, MEDIAN_TREES)))
    # delineators on the median noses at gulshan 1 (m5 owns gulshan 2's).
    for key, (centre, radius) in JUNCTIONS.items():
        if key in M5_NOSES:
            continue
        c = Point(centre)
        for part in city.parts(shape):
            if part.distance(c) > 40:
                continue
            ring = LineString(part.exterior.coords)
            nose = ring.interpolate(ring.project(c))
            inward = _unit(part.centroid.x - nose.x, part.centroid.y - nose.y)
            for i in range(3):
                q = (nose.x + inward[0] * (0.6 + i * 0.9), nose.y + inward[1] * (0.6 + i * 0.9))
                if part.contains(Point(q)):
                    out["items"].append(["delineator", *city.local(q), 0])
    _junctions(b, city, out, rng)
    _poles(city, out, kit, shape)
    _street_rows(city, shape, kit, rng)
    _overbridges(city, out)
    _pond(city, out, rng)
    path = city.ROOT / "deck/streetscape.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(
        f"Dhaka streetscape: {len(list(city.parts(shape)))} medians, {shape.area:,.0f} m², "
        f"{len(out['rails'])} railings, {len(out['items'])} items, {len(out['shrubs'])} shrubs, "
        f"{len(out['bridges'])} overbridges, {len(STATE['rows'])} planned trees, "
        f"{sum(len(run) // 2 for run in out['wires'])} utility poles in {len(out['wires'])} runs, {len(out['drops'])} service drops"
    )
    return out


def _junctions(b, city, out, rng):
    for key, (centre, radius) in JUNCTIONS.items():
        _yellow_box(b, centre, radius, city)
        c = Point(centre)
        walk = city.walk.intersection(c.buffer(radius + 40))
        footpath = walk.buffer(0.3)
        # guard rails along the footpaths approaching the junction.
        for run in _kerb_runs(city, centre, radius + 4, radius + 60):
            _rail(out, "guard", run.simplify(0.2), city)
        # corner bollards: kerb points that two different streets both pass close to.
        corner = []
        kerb = city.asphalt.intersection(c.buffer(radius + 20)).buffer(0.45, quad_segs=3).boundary
        ring = kerb.intersection(c.buffer(radius + 12).difference(c.buffer(radius - 4)))
        names = [(name, line.buffer(width / 2 + 9)) for name, width, _, line in city.roads if line.distance(c) < radius + 30]
        for piece in city.parts(ring, LineString):
            s = 0.0
            while s < piece.length:
                p = piece.interpolate(s)
                near = {name for name, zone in names if zone.contains(p)}
                if len(near) >= 2 and walk.contains(p) and city.clear((p.x, p.y), 0.3):
                    corner.append(p)
                    out["items"].append(["bollard", *city.local((p.x, p.y)), 0])
                    city.add_obstacle((p.x, p.y), 0.14)
                s += 1.7
        # the traffic police box: on the widest corner, set back from the kerb.
        best = None
        for p in corner:
            inward = _unit(p.x - c.x, p.y - c.y)
            q = (p.x + inward[0] * 2.2, p.y + inward[1] * 2.2)
            if not footpath.contains(Point(q)) or not city.clear(q, 1.1):
                continue
            room = city.structures.intersection(c.buffer(radius + 60)).distance(Point(q))
            if best is None or room > best[0]:
                # world (x, -y); the box's front (+z local) faces the junction.
                best = (room, q, math.atan2(-inward[0], inward[1]))
        if best:
            _, q, angle = best
            out["items"].append(["policebox", *city.local(q), round(angle, 3)])
            city.add_obstacle(q, 1.0)


# ------------------------------------------------------------ poles and wires

# dhaka's concrete utility poles stand at the kerb of almost every road below the
# main avenues, one side of the street, with bundles of power, phone and cable tv
# lines sagging between them and service drops into the buildings.
POLE_MAX_WIDTH = 12.0  # roads this wide or wider are the avenues: no overhead lines
POLE_SPACING = 30.0
POLE_KERB = 0.7  # behind the asphalt edge
POLE_RADIUS = 0.2
DROP_REACH = 14.0


def _on_deck(city, point):
    deck = getattr(city, "deck_zone", None)
    return deck is not None and not deck.is_empty and deck.intersects(point)


def _poles(city, out, kit, medians_shape):
    """utility poles on one side of each road below POLE_MAX_WIDTH, every ~30 m and
    clear of junctions, buildings and medians, with collision. writes runs of pole
    positions (consecutive poles carry a cable bundle) and service drops from a pole
    to the street face of a building beside it."""
    shapes = [f.shape for f in kit or []]
    tops = [f for f in kit or []]
    houses = STRtree(shapes) if shapes else None
    rng = random.Random(4096)
    for index, (name, width, one, line) in enumerate(city.roads):
        if width >= POLE_MAX_WIDTH or line.length < 24:
            continue
        side = 1 if (index * 7 + 3) % 2 else -1
        offset = width / 2 + POLE_KERB
        run, run_drops, spots = [], [], []

        def close():
            # a lone pole carries nothing: only runs of two or more are drawn and collide.
            if len(run) >= 4:
                out["drops"].extend([len(out["wires"]), *d] for d in run_drops)
                out["wires"].append(list(run))
                for q in spots:
                    city.add_obstacle(q, POLE_RADIUS)
            run.clear()
            run_drops.clear()
            spots.clear()

        s = rng.uniform(4, 12)
        while s < line.length - 4:
            spot = None
            for nudge in (0, 2.5, -2.5, 5):
                p, _ = city.pose(line, s + nudge, side * offset)
                point = Point(p)
                if not HIFI.contains(point) or not city.clear(p, 0.35) or city.near_crossing(point, 7):
                    continue
                if _on_deck(city, point):
                    continue
                if not medians_shape.is_empty and medians_shape.distance(point) < 1:
                    continue
                spot = p
                break
            if spot is None:
                close()
            else:
                x, z = city.local(spot)
                run += [x, z]
                spots.append(spot)
                if houses is not None and rng.random() < 0.45:
                    reach = Point(spot).buffer(DROP_REACH)
                    near = [i for i in houses.query(reach)]
                    if near:
                        i = min(near, key=lambda k: shapes[k].exterior.distance(Point(spot)))
                        wall = shapes[i].exterior
                        q = wall.interpolate(wall.project(Point(spot)))
                        d = q.distance(Point(spot))
                        f = tops[i]
                        y = min(f.height - 0.8, f.ground + f.storey * rng.choice((0.8, 1.6, 2.4)))
                        if 2.5 < d < DROP_REACH and y > 3.2:
                            qx, qz = city.local((q.x, q.y))
                            run_drops.append([len(run) // 2 - 1, qx, round(y, 2), qz])
            s += POLE_SPACING + rng.uniform(-4, 4)
        close()


def _street_rows(city, medians_shape, kit, rng):
    """footpath tree rows along the hero streets, and along the lake edges."""
    rows = STATE["rows"]
    shops = []
    for f in kit or []:
        if f.flags & facades.SHOPS:
            shops.append(f.shape)
    shopfronts = STRtree(shops) if shops else None
    # point tests against city-wide shapes go through trees and prepared copies.
    walk = city.walk.intersection(HIFI).difference(medians_shape.buffer(0.6))
    prepare(walk)
    walls = STRtree([shape for shape, _, _ in city.buildings])
    islands = STRtree(list(city.parts(medians_shape)))
    done = set()
    for name, width, one, line in city.roads:
        if not hero(name, line, width) or not HIFI.intersects(line):
            continue
        species, spacing = ROWS.get(name, DEFAULT_ROW)
        offset = width / 2 + 1.35
        s = spacing / 2
        while s < line.length - 2:
            for side in (-1, 1):
                p, _ = city.pose(line, s, side * offset)
                key = (round(p[0] / 3), round(p[1] / 3))
                if key in done:
                    continue
                point = Point(p)
                if not HIFI.contains(point) or not walk.contains(point) or _on_deck(city, point):
                    continue
                if len(islands.query(point, predicate="dwithin", distance=1.5)) or city.near_crossing(point, 13):
                    continue
                if len(walls.query(point, predicate="dwithin", distance=1.6)):
                    continue
                # a shop front needs its frontage; trees stand between, not before, them.
                if shopfronts is not None and len(shopfronts.query(point, predicate="dwithin", distance=3.2)):
                    continue
                done.add(key)
                rows.append((p, 5.5, _weighted(rng, species)))
            s += spacing
    # lake edges: a ring of rain trees, palms and flame trees just back from the water.
    pond = sunken(city)
    for water in city.parts(city.lake):
        if not HIFI.intersects(water) or water.area < 800:
            continue
        sunk = pond.intersects(water.representative_point())
        edge = water.buffer(5.5 if sunk else 3.5).exterior
        s = 0.0
        while s < edge.length:
            p = edge.interpolate(s)
            if HIFI.contains(p) and not city.near_crossing(p, 10) and not _on_deck(city, p):
                kind = _weighted(rng, ((RAIN, 4), (PALM, 2), (FLAME, 3), (GENERIC, 1)))
                rows.append(((p.x, p.y), 6, kind))
            s += 9 if sunk else 12


def trees(city, plant):
    """plant the queued rows (editions/layout.py calls this before the canopy fill)."""
    planted = 0
    for p, spacing, kind in STATE["rows"]:
        if plant(p, spacing, kind):
            planted += 1
    print(f"Dhaka street trees: {planted} of {len(STATE['rows'])} planned")


def _overbridges(city, out):
    for name, ways in OVERBRIDGES.items():
        lines = [LineString([survey(*q) for q in way]) for way in ways]
        if not any(HIFI.intersects(line) for line in lines):
            continue
        ends = defaultdict(int)
        for line in lines:
            for q in (line.coords[0], line.coords[-1]):
                ends[(round(q[0], 1), round(q[1], 1))] += 1
        spans = []
        for line in lines:
            spans.append([city.local(q) for q in line.coords])
        stairs = []
        for (x, y), count in ends.items():
            if count > 1:
                continue
            # the stair runs along the footpath, parallel to the nearest road.
            p = Point(x, y)
            road = min(city.roads, key=lambda r: r[3].distance(p))
            line = road[3]
            t = _tangent(line, line.project(p))
            for sign in (1, -1):
                foot = (x + sign * t[0] * 11, y + sign * t[1] * 11)
                if city.area.contains(Point(foot)) and not city.asphalt.contains(Point(foot)):
                    break
            stairs.append([*city.local((x, y)), *city.local(foot)])
            for k in range(0, 12, 2):
                q = (x + sign * t[0] * k, y + sign * t[1] * k)
                city.add_obstacle(q, 0.9)
        # piers where a span meets the ground: at each span end on the footpath.
        for line in lines:
            for q in (line.coords[0], line.coords[-1]):
                if not city.asphalt.contains(Point(q)):
                    city.add_obstacle(q, 0.4)
        out["bridges"].append({"name": name, "deck": OVERBRIDGE_DECK, "spans": spans, "stairs": stairs})


def _pond(city, out, rng):
    """the park pond: shrubs and canna on its bank, a tube rail along its top
    (broken where the footbridge lands)."""
    pond = sunken(city)
    if pond.is_empty:
        return
    bridges = []
    for line in city.data.get("paths", []):
        path = LineString(line)
        crossing = path.intersection(pond)
        if not crossing.is_empty and crossing.length > 3:
            bridges.append(path.buffer(4.5))
    landing = union_all(bridges) if bridges else Polygon()
    for water in city.parts(pond):
        # the bank falls from the lawn at the water's mapped edge to below the water.
        for depth, kinds in ((0.7, ((0, 3), (1, 2))), (1.6, ((0, 2), (1, 3))), (2.5, ((0, 4), (1, 1)))):
            for inner in city.parts(water.buffer(-depth)):
                ring = inner.exterior
                s = rng.uniform(0, 1.2)
                while s < ring.length:
                    p = ring.interpolate(s)
                    if not landing.contains(p):
                        x, z = city.local((p.x + rng.uniform(-0.3, 0.3), p.y + rng.uniform(-0.3, 0.3)))
                        y = -BANK_DROP * depth / BANK + 0.02
                        out["shrubs"].append([round(x, 2), round(y, 2), round(z, 2), _weighted(rng, kinds)])
                    s += rng.uniform(1.0, 1.7)
        crest = water.buffer(0.45).exterior
        keep = lambda q: not landing.contains(Point(q))  # noqa: E731
        for run in _ring_run(list(crest.coords), keep):
            line = LineString(run)
            if line.length > 3:
                _rail(out, "promenade", line.simplify(0.15), city, spacing=1.6, radius=0.15)
