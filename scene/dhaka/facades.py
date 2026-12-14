"""Dhaka facade kit for the whole district.

Every building in the district survey gets a typology, a storey count, a wall
colour and a list of faces. `plan()` decides those from OpenStreetMap tags
(facade-tags.json, from facade_tags.py), height, footprint, shop density,
street frontage and the neighbours. `draw()` bakes the walls into the district model with
texture coordinates that put one window bay and one storey on one cell of the
typology's procedural texture (deck/facades.js draws those textures), and a
vertex colour for the paint or glass tint. `write()` stores the faces for the
instanced balconies, slabs, sunshades, grills, rooftop tanks and stair huts
that deck/facades.js adds, and the ground floor sign bands the signage pass
reads.

Survey metres: x south, y east (the district's Blender axes). The deck's world
is (x, -y). Nothing here reads imagery or reference footage: every choice is a
rule over OpenStreetMap data and a seeded draw per building.
"""

import json
import math
import random
import re
from pathlib import Path

from shapely import LineString, Point, Polygon, STRtree, box, get_parts, prepare, union_all
from shapely.geometry.polygon import orient

# the facade kit draws every building in the district (it used to be one box).
HIFI = box(-1e6, -1e6, 1e6, 1e6)
TYPES = (
    "glass-office-tower",
    "residential-balcony",
    "commercial-podium",
    "villa-compound",
    "mall-plaza",
    "mosque",
    "tinshed-kiosk",
)
GLASS, RESIDENTIAL, PODIUM, VILLA, MALL, MOSQUE, TIN = TYPES

# texture grid per material: (bays, storeys) in one repeat of its canvas.
# deck/facades.js draws the canvases with the same grid (facades.test.mjs).
GRID = {
    "dk_resi": (4, 4),
    "dk_punch": (4, 4),
    "dk_podium": (4, 2),
    "dk_ribbon": (4, 2),
    "dk_curtain": (6, 4),
    "dk_mosque": (3, 1),
    "dk_tin": (4, 1),
    "dk_shop": (8, 1),
    "dk_pilotis": (6, 1),
    "dk_plain": (1, 1),
    "dk_office": (4, 4),
    "dk_led": (4, 2),
    "dk_clad": (4, 4),
    "dk_screen": (4, 4),
    "dk_wall": (4, 1),
    "dk_gate": (2, 1),
}
MATERIALS = tuple(GRID)
# street surfaces on the hero streets, drawn in world-aligned tiles (deck/facades.js).
GROUND = ("dk_paver_grey", "dk_paver_red", "dk_tactile", "dk_drain", "dk_kerb")

# typology: (bay width, storey height, ground storey height)
SHAPE = {
    GLASS: (1.5, 3.8, 4.6),
    RESIDENTIAL: (3.0, 3.05, 3.0),
    PODIUM: (3.2, 3.4, 4.2),
    VILLA: (3.3, 3.1, 3.2),
    MALL: (2.0, 4.5, 5.2),
    MOSQUE: (3.2, 4.5, 4.5),
    TIN: (2.0, 3.0, 3.0),
}

# counted floors to metres, per typology: (storey, ground storey). dhaka's
# apartments run about 3.2 m a floor, offices and shop podiums 3.8-4.2 m over a
# taller shop floor; the parapet is drawn on top (draw()). used for annotated
# floor counts here and in collect.py, so the survey and the kit agree.
ANNOTATED_STOREY = {
    GLASS: (4.0, 4.8),
    RESIDENTIAL: (3.2, 3.2),
    PODIUM: (3.8, 4.5),
    VILLA: (3.1, 3.1),
    MALL: (4.2, 5.0),
    MOSQUE: (4.5, 4.5),
    TIN: (3.0, 3.0),
}
# a counted floor number replaces an explicit osm height tag only from this confidence.
TRUST_OVER_TAG = 0.6


def annotated_height(typology, floors):
    """the wall height (below the parapet) of `floors` counted storeys."""
    storey, ground = ANNOTATED_STOREY.get(typology, ANNOTATED_STOREY[RESIDENTIAL])
    return round(ground + (max(1, floors) - 1) * storey, 1)


def trusted(entry, source):
    """whether an annotation's floor count sets the height over the survey's from
    `source`: always over a guess, open buildings or osm levels (all storey counts or
    worse), over an explicit osm height tag (no source) only when confident."""
    if not entry or not entry.get("floors"):
        return False
    return source is not None or (entry.get("conf") or 0) >= TRUST_OVER_TAG


# flags in the deck record
BALCONY, GRILL, GLAZED, TANK, HUT, SHOPS, SETBACK = (1 << i for i in range(7))

# special facades from the annotations' descriptions, a second set of flags:
# led screens over a podium, fins, a bronze perforated screen, metal cladding, an
# exposed frame, a deep cantilevered canopy. one screen is a single led panel over
# the entrance instead of a podium covered in them.
LED, FINS, BRONZE, CLAD, FRAME, CANOPY, ONE_SCREEN = (1 << i for i in range(7))
SPECIAL_WORDS = (
    (LED, re.compile(r"\bLED\b|video screen|billboard", re.I)),
    (FINS, re.compile(r"\bfins?\b", re.I)),
    (BRONZE, re.compile(r"perforated-metal|bronze perforated|bronze screen", re.I)),
    (CLAD, re.compile(r"cladding|black podium|podium band", re.I)),
    (FRAME, re.compile(r"\bframe\b|\bframed\b|grid frame", re.I)),
    (CANOPY, re.compile(r"cantilever|deep canop", re.I)),
)
COVERED = re.compile(r"cover|stacked|giant", re.I)

# a muted Dhaka palette: cream, off-white, terracotta, grey-blue glass and faded
# pastel paint.
PALETTE = {
    "paint": [
        ("#ece5d3", 5), ("#f1eee6", 6), ("#e6dcc3", 4), ("#dcd3bf", 3), ("#e9dcb4", 2),
        ("#e2c9bd", 2), ("#cfd9da", 2), ("#d5dfc8", 1), ("#c9c5bd", 3), ("#d8c3a0", 2),
        ("#b9714f", 1), ("#c7a98a", 1), ("#e8e1cf", 3),
    ],
    "commercial": [
        ("#e8e6e1", 5), ("#d9d4c7", 4), ("#c9c3b8", 3), ("#e4dccb", 3), ("#b9b2a6", 2),
        ("#d8ccb4", 2), ("#8a8d90", 1), ("#f0ece4", 3),
    ],
    "glass": [
        ("#4f6f82", 5), ("#3f7f8c", 3), ("#3b4b6b", 3), ("#5f8a7c", 2), ("#8a6a3a", 1),
        ("#8fa7b4", 3), ("#4a5560", 3), ("#5a7f9e", 2), ("#2f6f8f", 2),
    ],
    "tin": [("#8a5a3c", 3), ("#4a6f9a", 2), ("#4c7a5a", 2), ("#8d9196", 4), ("#a3443a", 1)],
    "mosque": [("#f2f0e8", 4), ("#dce8d4", 2), ("#ece3c8", 2)],
}
NAMED = {
    "white": "#f1eee6", "cream": "#ece5d3", "beige": "#e1d3b5", "grey": "#b9b6af", "gray": "#b9b6af",
    "brown": "#9a6b4a", "red": "#a8483a", "yellow": "#e9dcb4", "blue": "#8fa7b4", "green": "#a9c09a",
    "pink": "#e2c4bd", "orange": "#d08a55", "black": "#3a3a3a",
}

# roads whose fronts carry shops, by name, besides any road 6.7 m or wider.
COMMERCIAL_ROADS = {
    "Gulshan Avenue", "Kamal Ataturk Avenue", "Road 11", "Bir Uttam Rafiqul Islam Avenue",
    "Bir Uttam Mir Shawkat Sarak", "Madani Avenue", "Pragati Sarani", "New Airport Road",
    "Gulshan Badda Link Road", "DIT Road", "Felani Avenue", "Tejgaon Gulshan Link Road",
}
OFFICE = re.compile(r"tower|centre|center|bank|house|ltd|limited|group|office|plaza|head|bhaban|trade|corporate", re.I)
MARKET = re.compile(r"mall|market|shopping|bazar|bazaar|complex|super ?market|city cent|arcade", re.I)
MOSQUE_NAME = re.compile(r"mosque|masjid|মসজিদ|jame", re.I)
HOTEL = re.compile(r"hotel|inn|residence|suites|westin|sheraton|plaza|renaissance|amari|crowne", re.I)


def _here(name):
    for folder in (Path(__file__).resolve().parent,):
        if (folder / name).exists():
            return json.loads((folder / name).read_text())
    return None


def centre(points):
    return sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points)


def claimed(data):
    """survey ids the kit draws: every outline in the district."""
    return {
        b["id"]
        for b in data["buildings"]
        if len(b["points"]) >= 3 and HIFI.contains(Point(centre(b["points"])))
    }


def pick(seed, options):
    total = sum(w for _, w in options)
    r = random.Random(seed).random() * total
    for value, weight in options:
        r -= weight
        if r <= 0:
            return value
    return options[-1][0]


def hex_colour(value):
    if not value:
        return None
    value = str(value).strip().lower()
    if re.fullmatch(r"#?[0-9a-f]{6}", value):
        return "#" + value.lstrip("#")
    return NAMED.get(value)


def compass(nx, ny):
    """the compass direction an outward normal faces: x south, y east."""
    if abs(nx) >= abs(ny):
        return "S" if nx > 0 else "N"
    return "E" if ny > 0 else "W"


class Facade:
    __slots__ = (
        "key", "shape", "height", "typology", "floors", "storey", "ground", "bay", "phase", "row",
        "wall", "accent", "flags", "faces", "tower", "podium", "upper", "ground_mat", "source", "seed",
        "special", "tint", "stripe",
    )

    def street(self):
        """the faces that look onto a street: the deck details these and signs go on them.
        an annotated special facade the street probe missed (a forecourt or a plaza in
        front, as at diamond world) is detailed all round."""
        street = [face for face in self.faces if face[5]]
        if street or not getattr(self, "special", 0):
            return street
        return [(*face[:5], True, face[6]) for face in self.faces if math.dist(face[0], face[1]) >= 3]

    def record(self, local):
        """the deck record: [id, type, storeys above ground, storey, ground, height, bay, phase,
        row, wall, accent, flags, roof x, roof z, footprint area, street faces, special, tint,
        stripe]. a face is [ax, az, bx, bz, y0, y1, bays, street, material index] in world
        metres (x south, z west). special is the SPECIAL_WORDS flags; tint and stripe colour
        its fins, frame or screen."""
        roof = (self.tower if self.tower is not None else self.shape).representative_point()
        rx, rz = local((roof.x, roof.y))
        return [
            self.key, TYPES.index(self.typology), self.floors, round(self.storey, 2),
            round(self.ground, 2), round(self.height, 1), round(self.bay, 2), self.phase, self.row,
            int(self.wall[1:], 16), int(self.accent[1:], 16), self.flags, round(rx, 1), round(rz, 1),
            round(self.shape.area),
            [
                [*(round(v, 1) for v in (*local(a), *local(b))), round(y0, 2), round(y1, 2), n, 1, MATERIALS.index(mat)]
                for a, b, y0, y1, n, street, mat in self.street()
            ],
            self.special, int(self.tint[1:], 16), int(self.stripe[1:], 16),
        ]


def annotation_index(data, annotations):
    """annotated building -> survey id, by osm way, survey index or point."""
    ids = {b["id"] for b in data["buildings"]}
    out = {}
    pending = []
    for entry in (annotations or {}).get("buildings", []):
        key = entry.get("key", {})
        way = key.get("osm_way")
        index = key.get("survey_index")
        if way in ids:
            out[way] = entry
        elif index is not None and index < len(data["buildings"]):
            out[data["buildings"][index]["id"]] = entry
        elif key.get("point_xz") or entry.get("survey_xz"):
            pending.append((Point(key.get("point_xz") or entry["survey_xz"]), entry))
    return out, pending


def street_faces(shape, city, corridors):
    """outward faces of the footprint ring: (a, b, normal, street, road) where street means the
    face looks onto a road within 24 m across open ground, and road is that road's (name, width)."""
    ring = orient(shape, 1.0).exterior
    faces = []
    for a, b in zip(ring.coords[:-1], ring.coords[1:]):
        length = math.dist(a, b)
        if length < 1.2:
            continue
        dx, dy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        normal = (dy, -dx)
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        probe = (mid[0] + normal[0] * 1.6, mid[1] + normal[1] * 1.6)
        street, road = False, None
        if length >= 3 and city.clear(probe, 0.2):
            far = Point(mid[0] + normal[0] * 12, mid[1] + normal[1] * 12)
            hit = corridors.query(LineString([probe, (far.x, far.y)]).buffer(6), predicate="intersects")
            if len(hit):
                street = True
                near = min(hit, key=lambda i: corridors.geometries[i].distance(Point(probe)))
                road = city.roads[near][:2]
        faces.append((a, b, normal, street, road))
    return faces


def plan(city, annotations=None, tags=None):
    """a Facade for each building piece in the district, in city.buildings order.
    annotations are optional facts a caller may pass (tests do); the build has none."""
    annotations = annotations or {}
    tags = tags if tags is not None else (_here("facade-tags.json") or {"buildings": {}, "shops": []})
    data = city.data
    mine = claimed(data)
    by_id = {b["id"]: b for b in data["buildings"]}
    noted, pending = annotation_index(data, annotations)
    osm = tags.get("buildings", {})
    shops = STRtree([Point(p) for p in tags.get("shops", [])]) if tags.get("shops") else None

    corridors = STRtree([line for *_, line in city.roads])

    pieces = [(shape, h, key) for shape, h, key in city.buildings if key in mine]
    # annotations given only as a point claim the outline under or nearest to it.
    if pending:
        tree = STRtree([shape for shape, _, _ in pieces])
        for point, entry in pending:
            hit = tree.query(point.buffer(14), predicate="intersects")
            if len(hit):
                best = min(hit, key=lambda i: pieces[i][0].distance(point))
                noted.setdefault(pieces[best][2], entry)

    facades = []
    for shape, h, key in pieces:
        if not shape.intersects(city.area) or shape.area < 8:
            continue
        f = Facade()
        f.key, f.shape, f.height, f.seed = key, orient(shape, 1.0), h, key
        f.tower = f.podium = None
        survey = by_id.get(key, {})
        tag = osm.get(str(key)) or [None, None, None, None]
        entry = noted.get(key)
        if entry and entry.get("floors") and not trusted(entry, survey.get("source")):
            entry = {**entry, "floors": None}  # osm's level count stands
        faces = street_faces(f.shape, city, corridors)
        f.source = "annotation" if entry else "inferred"
        f.typology = entry["typology"] if entry and entry.get("typology") in TYPES else None
        density = len(shops.query(f.shape.buffer(30))) if shops is not None else 0
        f.typology = f.typology or infer(survey, tag, f.shape, h, faces, density, key)
        facades.append((f, entry, tag, faces, density))

    neighbours(facades)
    out = []
    for f, entry, tag, faces, density in facades:
        dimension(f, entry, tag, faces, density)
        out.append(f)
    return out


def frontage(faces):
    """(commercial road frontage, widest street width) of a footprint's street faces."""
    roads = [road for *_, street, road in faces if street and road]
    commercial = any(name in COMMERCIAL_ROADS or width >= 6.7 for name, width in roads)
    return commercial, max((width for _, width in roads), default=0)


def infer(survey, tag, shape, h, faces, density, key):
    """a typology from tags, height, footprint, frontage and shop density."""
    kind, levels, _, use = tag
    name = survey.get("name") or ""
    material = (survey.get("material") or "").lower()
    area = shape.area
    commercial, widest = frontage(faces)
    r = random.Random(key * 7 + 3).random()
    if kind in ("mosque",) or MOSQUE_NAME.search(name) or (use == "amenity=place_of_worship" and "church" not in name.lower() and "temple" not in name.lower()):
        return MOSQUE
    if material in ("tin", "metal") or kind in ("shed", "garage", "garages", "kiosk", "roof", "hut"):
        return TIN
    if area < 45 and h <= 5:
        return TIN
    if use in ("shop=mall", "shop=department_store") or (MARKET.search(name) and area >= 600) or (kind in ("retail", "commercial") and area >= 2500):
        return MALL
    if use == "tourism=hotel" or (HOTEL.search(name) and h >= 20):
        return GLASS if h >= 45 else MALL
    office = kind in ("office", "commercial") or (use or "").startswith("office=") or OFFICE.search(name)
    if h >= 36:
        if office or commercial or r < 0.25:
            return GLASS
        return RESIDENTIAL
    if kind in ("retail",) or (commercial and h >= 8 and (density >= 2 or widest >= 6.7)) or (density >= 4 and h >= 8):
        if h >= 20 and office and r < 0.5:
            return GLASS
        return PODIUM
    if office and h >= 14:
        return GLASS if r < 0.4 else PODIUM
    if h < 10.5 or kind in ("house", "detached", "bungalow"):
        return VILLA
    if kind in ("school", "university", "college", "hospital", "public", "government"):
        return PODIUM
    return RESIDENTIAL


def neighbours(facades):
    """a mid-rise block among annotated shop podiums on the same street is one too."""
    known = [(f.shape.centroid, f.typology) for f, entry, *_ in facades if entry]
    if not known:
        return
    tree = STRtree([p for p, _ in known])
    for f, entry, tag, faces, density in facades:
        if entry or f.typology not in (RESIDENTIAL, VILLA) or f.height < 9:
            continue
        near = [known[i][1] for i in tree.query(f.shape.centroid.buffer(70))]
        if len(near) >= 2 and near.count(PODIUM) * 2 > len(near) and frontage(faces)[0]:
            f.typology = PODIUM


def dimension(f, entry, tag, faces, density):
    """storeys, bays, colours, flags and the faces to draw."""
    t = f.typology
    bay, storey, ground = SHAPE[t]
    h = f.height
    rng = random.Random(f.key * 13 + 5)
    entry = entry or {}
    annotated = entry.get("floors")
    levels = tag[1]
    if t == TIN:
        ground = min(h, 3.2)
    if annotated and annotated >= 1:
        # the reference counted the storeys: they set the height, not the survey's
        # open buildings or guessed one (61% median error on the hero streets).
        storey, ground = ANNOTATED_STOREY[t]
        h = annotated_height(t, annotated)
        floors = annotated - 1
    elif levels and levels >= 1 and abs(ground + (levels - 1) * storey - h) < 0.4 * h + 3:
        floors = int(levels) - 1
    else:
        floors = max(0, round((h - ground) / storey))
    if t in (MOSQUE, TIN):
        floors = max(0, round((h - ground) / storey))
    h = max(h, ground + 0.4)
    if t == VILLA:
        # houses: the ground floor is one more storey of the same windows.
        floors = max(0, round(h / storey) - 1)
        ground = storey = h / (floors + 1)
    if floors:
        storey = (h - ground) / floors
        if not 2.6 <= storey <= 5.2:
            floors = max(1, round((h - ground) / SHAPE[t][1]))
            storey = (h - ground) / floors
    else:
        ground = h
    f.height, f.floors, f.storey, f.ground, f.bay = h, floors, storey, ground, bay
    f.phase = rng.randrange(GRID["dk_resi"][0] * 3)
    f.row = rng.randrange(4)

    key = {GLASS: "glass", TIN: "tin", MOSQUE: "mosque", PODIUM: "commercial", MALL: "commercial"}.get(t, "paint")
    f.wall = (entry.get("dominant") or hex_colour(tag[2]) or pick(f.key * 31 + 1, PALETTE[key])).lower()
    accents = entry.get("accent") or []
    f.accent = (accents[0] if accents else pick(f.key * 17 + 2, PALETTE["paint" if t == GLASS else "glass"])).lower()
    special(f, entry, faces)

    flags = 0
    if t == RESIDENTIAL or entry.get("balcony"):
        flags |= BALCONY
    if entry.get("grill") or (t in (RESIDENTIAL, VILLA) and entry.get("grill") is not False and rng.random() < 0.85):
        flags |= GRILL
    if entry.get("glass") or t in (GLASS, MALL):
        flags |= GLAZED
    if t not in (GLASS, TIN, MOSQUE) and h >= 6 and f.shape.area >= 60:
        flags |= TANK
    if t not in (TIN, MOSQUE) and floors >= 2 and f.shape.area >= 80:
        flags |= HUT
    commercial = frontage(faces)[0]
    if t in (PODIUM, MALL, TIN) or (t == GLASS and commercial) or (t == RESIDENTIAL and commercial and density >= 2):
        flags |= SHOPS
    f.flags = flags

    # towers over a podium step back above it, as Gulshan Avenue's do.
    if t in (GLASS, RESIDENTIAL) and floors >= 9 and f.shape.area >= 700:
        inner = f.shape.buffer(-3.2, join_style="mitre").simplify(0.3)
        if isinstance(inner, Polygon) and inner.area >= 0.45 * f.shape.area:
            f.tower = orient(inner, 1.0)
            f.podium = ground + 2 * storey
            f.flags |= SETBACK

    upper = {
        GLASS: "dk_office" if "punched" in (entry.get("windows") or "") else "dk_ribbon" if re.search(r"band|ribbon|spandrel", entry.get("windows") or "") else "dk_curtain",
        RESIDENTIAL: "dk_resi",
        PODIUM: ("dk_office" if "punched" in (entry.get("windows") or "") else "dk_ribbon") if entry.get("glass") else "dk_punch",
        VILLA: "dk_punch",
        MALL: "dk_office" if "punched" in (entry.get("windows") or "") else "dk_ribbon",
        MOSQUE: "dk_mosque",
        TIN: "dk_tin",
    }[t]
    if t == GLASS and not entry:
        r = rng.random()
        upper = "dk_ribbon" if r < 0.25 else "dk_office" if r < 0.4 else upper
    f.upper = upper
    f.ground_mat = {
        GLASS: "dk_shop", RESIDENTIAL: "dk_shop" if flags & SHOPS else "dk_pilotis", PODIUM: "dk_shop",
        VILLA: "dk_punch", MALL: "dk_shop", MOSQUE: "dk_mosque", TIN: "dk_tin",
    }[t]
    f.faces = []
    podium_top = f.podium or h
    for a, b, normal, street, road in faces:
        length = math.dist(a, b)
        n = max(1, round(length / bay))
        ground_mat = f.ground_mat
        if t == TIN and street:
            ground_mat = "dk_shop"
        if t in (GLASS, RESIDENTIAL, MALL) and not street and ground_mat == "dk_shop":
            ground_mat = "dk_plain" if t != RESIDENTIAL else "dk_pilotis"
        if t == VILLA:
            f.faces.append((a, b, 0.0, podium_top, n, street, upper))
            continue
        f.faces.append((a, b, 0.0, ground, max(1, round(length / 3.4)), street, ground_mat))
        if ground < podium_top - 0.05:
            mat = upper
            if t == MALL and street and len(f.faces) % 4 == 1:
                mat = "dk_curtain"
            low = ground
            if t == PODIUM and street:
                # sign boards over the first two floors above the shops, plain floors above.
                low = min(podium_top, ground + 2 * storey)
                f.faces.append((a, b, ground, low, n, street, "dk_podium"))
            if low < podium_top - 0.05:
                f.faces.append((a, b, low, podium_top, n, street, mat))
    if f.tower is not None:
        for a, b, normal, street, road in street_faces_plain(f.tower):
            n = max(1, round(math.dist(a, b) / bay))
            f.faces.append((a, b, f.podium, h, n, street, upper))
    specialise(f)


def nearest_colour(word, options):
    """the option closest to a named colour: "blue frame" among a building's colours."""
    target = NAMED.get(word)
    if not target or not options:
        return None
    rgb = lambda h: [int(h[i : i + 2], 16) for i in (1, 3, 5)]
    t = rgb(target)
    return min(options, key=lambda o: sum((p - q) ** 2 for p, q in zip(rgb(o), t)))


def inferred_special(f, faces):
    """special facades by rule where no description says otherwise: offices and
    malls on a commercial frontage carry fins, frames, cladding, canopies and led
    screens, in the proportions Dhaka's commercial streets show; a seeded draw per
    building picks which."""
    commercial, widest = frontage(faces)
    rng = random.Random(f.key * 97 + 29)
    a, b, c = rng.random(), rng.random(), rng.random()
    t = f.typology
    bits = 0
    if t == GLASS:
        bits |= FINS if a < 0.3 else FRAME if a < 0.5 else 0
        if commercial and b < 0.35:
            bits |= CANOPY
        if commercial and c < 0.12:
            bits |= ONE_SCREEN
    elif t == MALL and commercial:
        bits |= LED if a < 0.3 else ONE_SCREEN if a < 0.65 else 0
        bits |= CLAD if b < 0.3 else 0
        bits |= CANOPY if c < 0.4 else 0
    elif t == PODIUM and commercial and f.floors >= 2:
        if f.height >= 14 and widest >= 9 and a < 0.05:
            bits |= LED
        elif a < 0.14:
            bits |= ONE_SCREEN
        bits |= CLAD if b < 0.16 else FRAME if b < 0.26 else 0
    elif t == RESIDENTIAL and f.floors >= 5 and a < 0.05:
        bits |= FRAME
    return bits


def special(f, entry, faces=()):
    """the special facade flags and their colours: from a description where one is
    given, otherwise by rule (inferred_special)."""
    text = entry.get("windows") or ""
    bits = 0
    for bit, words in SPECIAL_WORDS:
        if words.search(text):
            bits |= bit
    if bits & LED and not COVERED.search(text):
        bits = (bits & ~LED) | ONE_SCREEN
    if not text:
        bits = inferred_special(f, faces)
    colours = [f.wall] + [a.lower() for a in entry.get("accent") or []]
    accents = colours[1:] or [f.accent]
    tint, stripe = accents[0], accents[1] if len(accents) > 1 else accents[0]
    named = re.search(r"(blue|green|red|black|white|grey|gold|orange|yellow)[\w-]* (?:square-grid )?(?:frame|fins)", text, re.I)
    if named:
        tint = nearest_colour(named.group(1).lower(), colours) or tint
    if bits & BRONZE:
        tint = nearest_colour("brown", accents) or "#9c7a4a"
    f.special, f.tint, f.stripe = bits, tint, stripe


def restyle(f, lo, hi, mat, pick=lambda face: True):
    """repaint the street faces' storeys between heights lo and hi in another material,
    splitting the faces that cross either height. the ground floor shops stay. a building
    the street probe missed (a plaza or a service lane in front) is restyled all round."""
    anywhere = not any(face[5] for face in f.faces)
    out = []
    for face in f.faces:
        a, b, y0, y1, n, street, m = face
        if not (street or anywhere) or m == "dk_shop" or y1 <= lo + 0.05 or y0 >= hi - 0.05 or not pick(face):
            out.append(face)
            continue
        if y0 < lo - 0.05:
            out.append((a, b, y0, lo, n, street, m))
        out.append((a, b, max(y0, lo), min(y1, hi), n, street, mat))
        if y1 > hi + 0.05:
            out.append((a, b, hi, y1, n, street, m))
    f.faces = out


def specialise(f):
    """the annotated special facades: led screens, metal cladding (fins, frames and
    canopies are instanced by the deck, the bronze screen is baked by draw)."""
    if not f.special or not f.floors:
        return
    top = f.podium or f.height
    if f.special & CLAD:
        restyle(f, f.ground, min(top, f.ground + 2 * f.storey), "dk_clad")
    if f.special & LED:
        # a podium covered in screens, up to six storeys over the shops.
        restyle(f, f.ground, min(top, f.ground + 6 * f.storey), "dk_led")
    elif f.special & ONE_SCREEN:
        street = [face for face in f.faces if face[5]] or f.faces
        if street:
            longest = max(street, key=lambda face: math.dist(face[0], face[1]))
            restyle(f, f.ground, f.ground + min(f.storey * 1.6, top - f.ground), "dk_led", lambda face: face[:2] == longest[:2])


def street_faces_plain(shape):
    ring = shape.exterior
    for a, b in zip(ring.coords[:-1], ring.coords[1:]):
        length = math.dist(a, b)
        if length < 1.2:
            continue
        dx, dy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        yield a, b, (dy, -dx), length >= 6, None


def linear(hex_value):
    """sRGB hex to linear rgb, as glTF vertex colours are."""
    out = []
    for i in (1, 3, 5):
        c = int(hex_value[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


WHITE = (1.0, 1.0, 1.0, 1.0)

# baked ambient occlusion where a wall meets the ground: the foot of a face is
# this much of its colour, rising to full over AO_RISE metres.
AO_FOOT, AO_RISE = 0.6, 2.6


def grounded(colour, y0, y1):
    """per-corner colours (a, b, c, d) for a face from y0 to y1: darker at the foot."""
    if y0 > 0.01:
        return colour
    top = min(1.0, AO_FOOT + (1 - AO_FOOT) * y1 / AO_RISE)
    foot = AO_FOOT if y1 <= 5 else AO_FOOT + 0.1
    low = tuple(c * foot for c in colour[:3]) + (colour[3],)
    high = tuple(c * top for c in colour[:3]) + (colour[3],)
    return [low, low, high, high]


CONCRETE = "#c9c5bd"


def draw(b, f):
    """bake one building: walls with grid texture coordinates and a paint colour, parapet, roofs."""
    paint = linear(f.wall)
    # a glass tower's plinth and parapet are concrete, not its glass tint.
    plain = linear(CONCRETE) if f.typology in (GLASS, MALL) else paint
    for index, (a, c, y0, y1, n, street, mat) in enumerate(f.faces):
        bays, rows = GRID[mat]
        colour = WHITE if mat in ("dk_shop", "dk_led") else plain if mat == "dk_plain" else paint
        if mat == "dk_led":
            # screens about 6.4 m wide and 3.4 m tall, each face starting on another one.
            length = math.dist(a, c)
            u0, v0 = ((f.phase + index) % bays) / bays, (index % rows) / rows
            u1, v1 = u0 + length / 6.4 / bays, v0 + (y1 - y0) / 3.4 / rows
            uv = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        elif mat == "dk_plain":
            length = math.dist(a, c)
            uv = [(0, y0 / 4), (length / 4, y0 / 4), (length / 4, y1 / 4), (0, y1 / 4)]
        elif y0 < 0.01 and mat in ("dk_shop", "dk_pilotis"):
            # each building and face starts somewhere else along the strip of shops.
            u0 = ((f.phase + index * 3) % bays) / bays
            uv = [(u0, 0), (u0 + n / bays, 0), (u0 + n / bays, 1), (u0, 1)]
        else:
            # one storey per texture row, one bay per column; the phase shifts the pattern
            # along each face and the row the stack starts on.
            u0 = f.phase / bays
            v0 = (f.row + (y0 - f.ground) / f.storey) / rows if f.floors else 0
            v1 = (f.row + (y1 - f.ground) / f.storey) / rows if f.floors else 1
            if mat in ("dk_tin", "dk_mosque") or not f.floors:
                v0, v1 = y0 / max(f.ground, 0.1) / rows, y1 / max(f.ground, 0.1) / rows
            if mat == "dk_punch" and y0 < 0.01:
                v0, v1 = f.row / rows, (f.row + y1 / f.ground) / rows
            uv = [(u0, v0), (u0 + n / bays, v0), (u0 + n / bays, v1), (u0, v1)]
        b.quad(mat, b.point(a, y0), b.point(c, y0), b.point(c, y1), b.point(a, y1), uv=uv, colour=grounded(colour, y0, y1))
    if f.special & BRONZE:
        bronze(b, f)
    top = f.height
    tin = f.typology == TIN
    rims = [(f.shape, f.podium)] if f.tower is not None else []
    rims.append((f.tower if f.tower is not None else f.shape, top))
    for shape, level in rims:
        if not tin:
            ring = shape.exterior.coords
            for a, c in zip(ring[:-1], ring[1:]):
                length = math.dist(a, c)
                b.quad(
                    "dk_plain",
                    b.point(a, level),
                    b.point(c, level),
                    b.point(c, level + 0.95),
                    b.point(a, level + 0.95),
                    uv=[(0, 0.75), (length / 4, 0.75), (length / 4, 1), (0, 1)],
                    colour=plain,
                )
        roof = "steel" if tin else "stone"
        if shape is f.shape and f.tower is not None:
            b.surface(roof, shape.difference(f.tower), level)
        else:
            b.surface(roof, shape, level)


def bronze(b, f):
    """a perforated bronze screen standing 0.4 m off the middle of the longest street
    face, from the first floor over the shops to two storeys under the roof."""
    street = [face for face in f.faces if face[5]]
    if not street:
        return
    a, c, *_ = max(street, key=lambda face: math.dist(face[0], face[1]))
    length = math.dist(a, c)
    dx, dy = (c[0] - a[0]) / length, (c[1] - a[1]) / length
    out = (dy * 0.4, -dx * 0.4)
    span = min(length * 0.45, 14)
    mid = (a[0] + c[0]) / 2 + out[0], (a[1] + c[1]) / 2 + out[1]
    p = (mid[0] - dx * span / 2, mid[1] - dy * span / 2)
    q = (mid[0] + dx * span / 2, mid[1] + dy * span / 2)
    y0, y1 = f.ground + 0.3, max(f.ground + f.storey, f.height - 2 * f.storey)
    bays, rows = GRID["dk_screen"]
    uv = [(0, 0), (span / 1.8 / bays, 0), (span / 1.8 / bays, (y1 - y0) / 1.8 / rows), (0, (y1 - y0) / 1.8 / rows)]
    b.quad("dk_screen", b.point(p, y0), b.point(q, y0), b.point(q, y1), b.point(p, y1), uv=uv, colour=linear(f.tint))


def sign_bands(f, local=lambda p: (p[0], -p[1])):
    """ground floor fascia bands on the street faces of a building with shops: where the
    signage pass puts its boards. returns dicts in world metres (x south, z west)."""
    if not f.flags & SHOPS:
        return []
    bands = []
    for index, (a, c, y0, y1, n, street, mat) in enumerate(f.street()):
        if y0 > 0.01 or mat != "dk_shop":
            continue
        length = math.dist(a, c)
        if length < 2.4:
            continue
        dx, dy = (c[0] - a[0]) / length, (c[1] - a[1]) / length
        nx, ny = dy, -dx
        inset = min(0.3, length * 0.05)
        p = (a[0] + dx * inset + nx * 0.06, a[1] + dy * inset + ny * 0.06)
        q = (c[0] - dx * inset + nx * 0.06, c[1] - dy * inset + ny * 0.06)
        top = y1 - 0.18
        floors = [(1, top - 0.92, top)]
        if f.typology == PODIUM:
            for k in (1, 2):
                if k <= f.floors:
                    base = f.ground + (k - 1) * f.storey
                    floors.append((k + 1, base + f.storey * 0.62, base + f.storey * 0.95))
        for floor, bottom, upper in floors:
            bands.append(
                {
                    "id": f.key,
                    "face": index,
                    "floor": floor,
                    "facing": compass(nx, ny),
                    "a": [round(v, 2) for v in local(p)],
                    "b": [round(v, 2) for v in local(q)],
                    "normal": [round(nx, 4), round(-ny, 4)],
                    "bottom": round(bottom, 2),
                    "top": round(upper, 2),
                    "width": round(length - 2 * inset, 2),
                }
            )
    return bands


def write(path, facades, local):
    counts = {t: 0 for t in TYPES}
    for f in facades:
        counts[f.typology] += 1
    payload = {
        "about": "Dhaka facade kit, the whole district (scene/dhaka/facades.py). World metres, x south, z west.",
        "types": TYPES,
        "materials": MATERIALS,
        "grid": GRID,
        "fields": ["id", "type", "floors", "storey", "ground", "height", "bay", "phase", "row", "wall", "accent", "flags", "roofX", "roofZ", "area", "streetFaces", "special", "tint", "stripe"],
        "faceFields": ["ax", "az", "bx", "bz", "y0", "y1", "bays", "street", "material"],
        "buildings": [f.record(local) for f in facades],
        # sign bands are derived from the records (signBands() in deck/facades.js, sign_bands() here).
        "counts": counts,
    }
    Path(path).write_text(json.dumps(payload, separators=(",", ":")))
    return counts


# ------------------------------------------------------------------ compound walls

# villa plots in gulshan, banani and baridhara sit behind rendered boundary walls
# 2.4-3 m tall at the back of the footpath, with a steel gate and a guard hut beside
# it: white and cream render, some grey, black, red brick and terracotta; gates
# black, dark green, grey or brown.
WALL_PAINT = [
    ("#f1eee6", 7), ("#ece5d3", 5), ("#e6dcc3", 3), ("#dcd3bf", 2), ("#c9c5bd", 3),
    ("#2a2a2a", 1), ("#a63a2e", 1), ("#e2c9bd", 1), ("#d5dfc8", 1),
]
GATE_PAINT = [("#1f1f1f", 6), ("#2b3a2e", 2), ("#5b6168", 3), ("#3a2a22", 1), ("#6f7377", 1)]
WALL_THICK = 0.22
GATE_WIDTH = 3.6
# the footpath is the asphalt grown by 4.85 m (district.walk); walls stand just behind it.
FOOTPATH = 4.85


# streets whose apartment blocks stand behind compound walls and gates, not flush
# on the footpath: walls with trees behind them.
WALLED_AVENUES = {"Gulshan Avenue", "Road 69", "Road 70", "Road 71", "Bir Uttam Mir Shawkat Sarak"}


class Wall:
    __slots__ = ("p", "q", "height", "paint", "kind", "key")

    def __init__(self, p, q, height, paint, kind, key):
        self.p, self.q, self.height, self.paint, self.kind, self.key = p, q, height, paint, kind, key


def compound_walls(city, facades):
    """the boundary walls, gates and guard huts along the street fronts of villa plots.
    returns (walls, huts): Wall pieces in survey metres and huts as (centre, angle)."""
    roads = [(width, line) for _, width, _, line in city.roads]
    road_tree = STRtree([line for _, line in roads])
    houses = [f.shape for f in facades]
    house_tree = STRtree(houses) if houses else None
    others = [shape for shape in city.footprints]
    other_tree = STRtree(others) if others else None
    water = [w for w in get_parts(city.lake) if not w.is_empty] if not city.lake.is_empty else []
    water_tree = STRtree(water) if water else None
    placed = {}  # 40 m cell -> wall strips already placed
    walls, huts = [], []

    def near(tree, geoms, shape, pad):
        if tree is None:
            return []
        return [geoms[i] for i in tree.query(shape.buffer(pad))]

    # apartment compounds on the avenues are walled and gated too, not only villas.
    avenues = [line.buffer(width / 2 + FOOTPATH + 28) for name, width, _, line in city.roads if name in WALLED_AVENUES]
    avenue = union_all(avenues) if avenues else Polygon()
    prepare(avenue)
    for f in facades:
        apartment = f.typology == RESIDENTIAL and not f.flags & SHOPS and avenue.intersects(f.shape)
        if f.typology != VILLA and not apartment:
            continue
        rng = random.Random(f.key * 41 + 9)
        paint = pick(f.key * 53 + 3, WALL_PAINT)
        if f.source == "annotation" and f.wall:
            paint = f.wall
        height = round(rng.uniform(2.4, 3.0), 2)
        gate_paint = pick(f.key * 59 + 1, GATE_PAINT)
        gated = False
        for a, c, y0, y1, n, street, mat in f.faces:
            length = math.dist(a, c)
            if not street or y0 > 0.01 or length < 3:
                continue
            # rings run counter-clockwise, so the outward normal is the edge turned right.
            dx, dy = (c[0] - a[0]) / length, (c[1] - a[1]) / length
            normal = (dy, -dx)
            mid = Point((a[0] + c[0]) / 2, (a[1] + c[1]) / 2)
            ray = LineString([(mid.x + normal[0] * 0.3, mid.y + normal[1] * 0.3), (mid.x + normal[0] * 32, mid.y + normal[1] * 32)])
            hit = None
            for i in road_tree.query(ray.buffer(FOOTPATH + 8)):
                width, line = roads[i]
                cut = ray.intersection(line.buffer(width / 2 + FOOTPATH + 0.12, quad_segs=2))
                if not cut.is_empty:
                    d = mid.distance(cut)
                    hit = d if hit is None else min(hit, d)
            # the wall's centre stands a little behind the back of the footpath.
            if hit is None or hit < 1.4 or hit > 30:
                continue
            setback = hit - WALL_THICK / 2 - 0.05
            reach = min(3.0, setback)
            p = (a[0] + normal[0] * setback - dx * reach, a[1] + normal[1] * setback - dy * reach)
            q = (c[0] + normal[0] * setback + dx * reach, c[1] + normal[1] * setback + dy * reach)
            line = LineString([p, q])
            keep_out = []
            for i in road_tree.query(line.buffer(FOOTPATH + 8)):
                width, road_line = roads[i]
                keep_out.append(road_line.buffer(width / 2 + FOOTPATH + 0.05, quad_segs=2))
            keep_out += [g.buffer(0.45) for g in near(other_tree, others, line, 1)]
            keep_out += [g.buffer(1.0) for g in near(water_tree, water, line, 2)]
            cx, cy = int(mid.x // 40), int(mid.y // 40)
            for i in range(cx - 1, cx + 2):
                for j in range(cy - 1, cy + 2):
                    keep_out += placed.get((i, j), [])
            if keep_out:
                line = line.difference(union_all(keep_out))
            pieces = [piece for piece in get_parts(line) if isinstance(piece, LineString) and piece.length >= 1.5]
            if not pieces:
                continue
            for piece in pieces:
                placed.setdefault((cx, cy), []).append(piece.buffer(0.7, cap_style="flat"))
            # one gate per plot, on its longest piece of wall, near the house's front door.
            main = max(pieces, key=lambda piece: piece.length)
            for piece in pieces:
                ends = list(piece.coords)
                u, v = ends[0], ends[-1]
                if piece is main and not gated and piece.length >= 6.4:
                    gated = True
                    along = piece.project(mid) + rng.uniform(-0.25, 0.25) * piece.length
                    g0 = min(max(along - GATE_WIDTH / 2, 1.2), piece.length - GATE_WIDTH - 1.2)
                    g1 = g0 + GATE_WIDTH
                    s0, s1 = piece.interpolate(g0), piece.interpolate(g1)
                    walls.append(Wall(u, (s0.x, s0.y), height, paint, "wall", f.key))
                    walls.append(Wall((s0.x, s0.y), (s1.x, s1.y), height + 0.25, gate_paint, "gate", f.key))
                    walls.append(Wall((s1.x, s1.y), v, height, paint, "wall", f.key))
                    # the guard hut stands inside the wall, beside the gate.
                    if setback >= 3.6:
                        side = 1 if rng.random() < 0.5 else -1
                        at = piece.interpolate(g1 + 1.4 if side > 0 else g0 - 1.4)
                        centre = (at.x - normal[0] * 1.35, at.y - normal[1] * 1.35)
                        hut = Point(centre).buffer(1.25, cap_style="square")
                        if not any(g.intersects(hut) for g in near(house_tree, houses, hut, 0.4)) and not any(
                            g.intersects(hut) for g in near(other_tree, others, hut, 0.4)
                        ):
                            huts.append((centre, math.atan2(dy, dx), f.key))
                else:
                    walls.append(Wall(u, v, height, paint, "wall", f.key))
    return walls, huts


def wall_strip(w):
    return LineString([w.p, w.q]).buffer(WALL_THICK / 2, cap_style="flat")


def draw_walls(b, walls, huts):
    """bake the walls (dk_wall, one ~2.8 m panel per texture cell), the gates (dk_gate)
    with their posts, and the guard huts."""
    for w in walls:
        length = math.dist(w.p, w.q)
        if length < 0.2:
            continue
        dx, dy = (w.q[0] - w.p[0]) / length, (w.q[1] - w.p[1]) / length
        nx, ny = dy * WALL_THICK / 2, -dx * WALL_THICK / 2
        colour = linear(w.paint)
        sides = [((w.p[0] + nx, w.p[1] + ny), (w.q[0] + nx, w.q[1] + ny)), ((w.q[0] - nx, w.q[1] - ny), (w.p[0] - nx, w.p[1] - ny))]
        if w.kind == "gate":
            bays, rows = GRID["dk_gate"]
            u0 = (w.key % bays) / bays
            for p, q in sides:
                uv = [(u0, 0), (u0 + length / GATE_WIDTH / bays, 0), (u0 + length / GATE_WIDTH / bays, 1), (u0, 1)]
                b.quad("dk_gate", b.point(p, 0), b.point(q, 0), b.point(q, w.height - 0.1), b.point(p, w.height - 0.1), uv=uv, colour=colour)
            for end in (w.p, w.q):
                b.box("dk_plain", b.point(end, (w.height + 0.45) / 2), 0.55, 0.55, w.height + 0.45, math.atan2(dy, dx), 4)
            continue
        bays, rows = GRID["dk_wall"]
        u0 = (w.key % bays) / bays
        u1 = u0 + length / 2.8 / bays
        for p, q in sides:
            b.quad("dk_wall", b.point(p, 0), b.point(q, 0), b.point(q, w.height), b.point(p, w.height), uv=[(u0, 0), (u1, 0), (u1, 1), (u0, 1)], colour=grounded(colour, 0, w.height))
        top = [b.point(p, w.height) for p in (sides[0][0], sides[0][1], sides[1][0], sides[1][1])]
        b.quad("dk_plain", *top, uv=[(0, 0.8), (length / 4, 0.8), (length / 4, 0.85), (0, 0.85)], colour=colour)
        for p, q in ((sides[1][1], sides[0][0]), (sides[0][1], sides[1][0])):
            b.quad("dk_plain", b.point(p, 0), b.point(q, 0), b.point(q, w.height), b.point(p, w.height), uv=[(0, 0), (0.06, 0), (0.06, w.height / 4), (0, w.height / 4)], colour=colour)
    for centre, angle, key in huts:
        b.box("dk_plain", b.point(centre, 1.25), 1.8, 1.8, 2.5, angle, 4)
        b.box("stone", b.point(centre, 2.56), 2.3, 2.3, 0.12, angle, 4)
        # a window looking out over the gate.
        out = (math.cos(angle), math.sin(angle))
        side = (out[1], -out[0])
        mid = (centre[0] + side[0] * 0.92, centre[1] + side[1] * 0.92)
        a = (mid[0] - out[0] * 0.55, mid[1] - out[1] * 0.55)
        c = (mid[0] + out[0] * 0.55, mid[1] + out[1] * 0.55)
        b.wall("entryglass", a, c, 1.1, 1.9, 1, True)


def build_walls(b, city, facades):
    """walls, gates and huts for the villa plots, baked; the street-front strips also
    join the district's collision footprints and keep its trees off the wall line."""
    walls, huts = compound_walls(city, facades)
    draw_walls(b, walls, huts)
    strips = [wall_strip(w) for w in walls if math.dist(w.p, w.q) >= 0.3]
    city.footprints.extend(strips)
    if strips:
        tree = STRtree(strips)
        clear = city.clear

        def clear_of_walls(p, radius):
            return clear(p, radius) and not len(tree.query(Point(p[0], p[1]), predicate="dwithin", distance=radius + 0.3))

        city.clear = clear_of_walls
    length = sum(math.dist(w.p, w.q) for w in walls)
    gates = sum(w.kind == "gate" for w in walls)
    return {"walls": len(walls), "metres": round(length), "gates": gates, "huts": len(huts)}


# ------------------------------------------------------------------ hero streets

# dhaka's footpath finish on the main streets: grooved grey tiles with an ochre
# tactile strip down the middle, or red pavers with a yellow strip near the kerb;
# black and yellow painted kerbs; concrete drain covers along the kerb.
HERO_ROADS = {
    "Gulshan Avenue": "grey",
    "Gulshan 2 Circle": "grey",
    "Kamal Ataturk Avenue": "red",
    "Road 11": "red",
    "Road 69": "grey",
    "Road 70": "grey",
    "Road 71": "grey",
}
# survey (south, east) centres of the two circles and how far their dressing reaches.
HERO_CIRCLES = [((0.0, 0.0), 220, "grey"), ((-1580.0, -258.0), 220, "grey")]
TACTILE = {"grey": (2.1, 2.7), "red": (1.0, 1.6)}
DRAIN = 0.7


# any other road at least this wide (the avenues and main roads) gets a finish too:
# grey tiles on the widest, red pavers on the rest, chosen per road name.
FINISH_WIDTH = 9.0


def finish_style(name, width):
    style = HERO_ROADS.get(name)
    if style:
        return style
    if width < FINISH_WIDTH:
        return None
    if width >= 12.5:
        return "grey"
    return "red" if sum(map(ord, name or "road")) % 3 == 0 else "grey"


def hero_zones(city):
    zones = {"grey": [], "red": []}
    for name, width, _, line in city.roads:
        style = finish_style(name, width)
        if not style or not HIFI.intersects(line):
            continue
        if name == "Road 11" and width < FINISH_WIDTH and line.centroid.y > -300:
            continue  # banani's road 11, not gulshan's.
        zones[style].append(line.buffer(width / 2 + FOOTPATH + 1.5, cap_style="flat"))
    for centre, radius, style in HERO_CIRCLES:
        zones[style].append(Point(centre).buffer(radius))
    red = union_all(zones["red"]) if zones["red"] else Polygon()
    grey = union_all(zones["grey"]).difference(red) if zones["grey"] else Polygon()
    return {"grey": grey, "red": red}


def streetscape(b, city):
    """the hero streets' footpath finish: pavers, tactile strips, drain covers and
    painted kerbs, over the district's plain footpath."""
    zones = hero_zones(city)
    reach = union_all([z for z in zones.values() if not z.is_empty])
    if reach.is_empty:
        return {}
    asphalt = city.asphalt.intersection(reach.buffer(8))
    walk = city.walk.intersection(reach)
    prepare(walk)
    stats = {}
    kerb = 0.0
    for style, zone in zones.items():
        if zone.is_empty:
            continue
        area = walk.intersection(zone)
        if area.is_empty:
            continue
        lo, hi = TACTILE[style]
        near = asphalt.buffer(DRAIN, quad_segs=2)
        strip = asphalt.buffer(hi, quad_segs=2).difference(asphalt.buffer(lo, quad_segs=2)).intersection(area)
        paver = area.difference(near).difference(strip)
        b.surface("dk_paver_" + style, paver.simplify(0.05), 0.150, 1.2)
        b.surface("dk_tactile", strip.simplify(0.05), 0.153, 0.6)
        stats[style] = round(area.area)
    # the kerb line: edges of the asphalt that border a hero footpath.
    for poly in get_parts(asphalt):
        for ring in (poly.exterior, *poly.interiors):
            coords = list(ring.coords)
            for a, c in zip(coords[:-1], coords[1:]):
                length = math.dist(a, c)
                if length < 0.25:
                    continue
                dx, dy = (c[0] - a[0]) / length, (c[1] - a[1]) / length
                mid = ((a[0] + c[0]) / 2, (a[1] + c[1]) / 2)
                # which side is footpath: probe both ways.
                nx, ny = dy, -dx
                out = Point(mid[0] + nx * 0.4, mid[1] + ny * 0.4)
                if not walk.contains(out):
                    nx, ny = -nx, -ny
                    out = Point(mid[0] + nx * 0.4, mid[1] + ny * 0.4)
                    if not walk.contains(out):
                        continue
                # paint on the kerb face, a centimetre into the road.
                p = (a[0] - nx * 0.012, a[1] - ny * 0.012)
                q = (c[0] - nx * 0.012, c[1] - ny * 0.012)
                b.wall("dk_kerb", p, q, -0.06, 0.15, 2.0)
                # drain covers along the kerb on the footpath, one slab per metre.
                p2 = (a[0] + nx * 0.03, a[1] + ny * 0.03)
                q2 = (c[0] + nx * 0.03, c[1] + ny * 0.03)
                p3 = (a[0] + nx * DRAIN, a[1] + ny * DRAIN)
                q3 = (c[0] + nx * DRAIN, c[1] + ny * DRAIN)
                start = (kerb % 1.0)
                uv = [(start, 0), (start + length, 0), (start + length, 1), (start, 1)]
                b.quad("dk_drain", b.point(p2, 0.152), b.point(q2, 0.152), b.point(q3, 0.152), b.point(p3, 0.152), uv=uv)
                kerb += length
    stats["kerb"] = round(kerb)
    return stats
