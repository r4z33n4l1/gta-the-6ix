# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium==4.2.0", "shapely==2.2.0", "pyarrow==21.0.0"]
# ///
"""real shop, restaurant, bank and building names for dhaka's facades.

uv run scene/dhaka/stores/collect.py /path/to/bangladesh.osm.pbf [/path/to/places.parquet]

reads openstreetmap businesses and named buildings around the playable map, and
optionally overture maps places (a bbox download, see README-sources.md) to fill
gaps. every business is snapped to the street-facing wall of the building that
holds it, or the nearest one: the detailed district's footprints come from
dhaka.json, the regional boxes from region/world.json.gz. the result is
deck/stores.json, in game metres (x south, z west of gulshan 1 circle).

the same inputs give the same file. rerun it after dhaka.json or the regional
buildings change, so signs sit on the walls the game draws.
"""

import json
import gzip
import math
import re
import shutil
import unicodedata
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

import osmium
from shapely import LineString, Point, Polygon, STRtree, box, union_all, prepare
from shapely.geometry.polygon import orient

HERE = Path(__file__).resolve().parent
DHAKA = HERE.parent
ORIGIN = (23.7806, 90.4168)
SOUTH, EAST = 111100, 101900
# the detailed district in survey metres (south, east), as collect.py writes it.
DISTRICT = (-2900, -1750, 1550, 1950)
# the district core keeps finer outlines; scene/editions/stage.mjs simplifies the rest more.
CORE = box(-1800, -1300, 700, 1100)
# the stores box adds tejgaon, kawran bazar, panthapath and dhanmondi to the south west.
STORES = (-2900, -4800, 5000, 1950)
LAT_MIN, LAT_MAX = ORIGIN[0] - STORES[2] / SOUTH, ORIGIN[0] - STORES[0] / SOUTH
LON_MIN, LON_MAX = ORIGIN[1] + STORES[1] / EAST, ORIGIN[1] + STORES[3] / EAST
BENGALI = re.compile("[ঀ-৿]")
LATIN = re.compile("^[\\x00-\\u024f\\u2018-\\u201d\\u2013\\u2014]+$")

# sign styles, in the order deck/stores-art.js draws them.
STYLES = [
    "shop",  # 0 general retail
    "food",  # 1 restaurants and fast food
    "cafe",  # 2 cafes, tea, juice
    "sweets",  # 3 bakeries, sweets, confectionery
    "pharmacy",  # 4 green cross
    "health",  # 5 hospitals, clinics, dentists, labs
    "bank",  # 6 banks and money
    "grocery",  # 7 supermarkets, general and department stores
    "garment",  # 8 clothes, tailors, saree, shoes, jewellery, beauty
    "tech",  # 9 electronics, phones, computers
    "hotel",  # 10 hotels and guest houses
    "school",  # 11 schools, colleges, universities, coaching
    "worship",  # 12 mosques, temples, churches
    "office",  # 13 offices and companies
    "civic",  # 14 government, police, embassies
    "fuel",  # 15 filling stations
    "mall",  # 16 shopping centres and markets
    "tower",  # 17 named buildings
]
S = {name: i for i, name in enumerate(STYLES)}

AMENITY = {
    "restaurant": "food",
    "fast_food": "food",
    "food_court": "food",
    "cafe": "cafe",
    "ice_cream": "sweets",
    "pharmacy": "pharmacy",
    "hospital": "health",
    "clinic": "health",
    "doctors": "health",
    "dentist": "health",
    "bank": "bank",
    "bureau_de_change": "bank",
    "money_transfer": "bank",
    "school": "school",
    "college": "school",
    "university": "school",
    "kindergarten": "school",
    "language_school": "school",
    "training": "school",
    "place_of_worship": "worship",
    "fuel": "fuel",
    "police": "civic",
    "townhall": "civic",
    "courthouse": "civic",
    "post_office": "civic",
    "fire_station": "civic",
    "embassy": "civic",
    "marketplace": "mall",
    "community_centre": "office",
    "library": "school",
    "cinema": "shop",
    "theatre": "shop",
    "arts_centre": "shop",
    "events_venue": "food",
    "veterinary": "health",
}
SHOP = {
    "bakery": "sweets",
    "confectionery": "sweets",
    "pastry": "sweets",
    "chocolate": "sweets",
    "tea": "cafe",
    "coffee": "cafe",
    "beverages": "cafe",
    "chemist": "pharmacy",
    "medical_supply": "pharmacy",
    "supermarket": "grocery",
    "convenience": "grocery",
    "general": "grocery",
    "department_store": "grocery",
    "variety_store": "grocery",
    "greengrocer": "grocery",
    "butcher": "grocery",
    "seafood": "grocery",
    "clothes": "garment",
    "tailor": "garment",
    "fabric": "garment",
    "boutique": "garment",
    "shoes": "garment",
    "jewelry": "garment",
    "bag": "garment",
    "fashion_accessories": "garment",
    "cosmetics": "garment",
    "beauty": "garment",
    "hairdresser": "garment",
    "electronics": "tech",
    "mobile_phone": "tech",
    "computer": "tech",
    "mobile_recharge": "tech",
    "appliance": "tech",
    "electrical": "tech",
    "hifi": "tech",
    "camera": "tech",
    "mall": "mall",
    "optician": "health",
}
OFFICE = {"government": "civic", "diplomatic": "civic", "educational_institution": "school"}
# names that are only a description, not a business's own name.
GENERIC = {
    "shop", "store", "pharmacy", "restaurant", "bank", "atm", "mosque", "masjid",
    "hotel", "school", "office", "cafe", "tea stall", "tea store", "hospital",
    "clinic", "salon", "tailor", "laundry", "general store", "grocery", "market",
    "fuel", "petrol pump", "filling station", "medicine", "bakery", "hardware",
    "garage", "variety shop", "mobile shop", "cosmetics", "computer", "electrical store",
    "water_point", "unnamed", "building", "commercial", "residential", "apartment",
    "mobile recharge", "street vendors", "tea shop", "store room", "medical store",
    "pharmacy shop", "grocery shop", "food shop", "telecom",
}
# building names that read as a house number or a plot, not a name on a wall.
ADDRESS = re.compile(
    r"^(house|home|plot|holding|road|building|block|flat|apartment|bari|h\.?\s?#?|#)\s*[-#:.]?\s*[\d/A-Za-z-]{0,6}$|^[\d\s/#,.-]+$",
    re.I,
)

# words that only say what a shop sells. a name made of nothing else ("Saloon",
# "Tailor Shop", "Electronics Shop", "Bakery Shop") is a category, not a business.
TRADE = set("""
shop shops store stores saloon salon parlour parlor beauty tailor tailors tailoring electronics
electronic electric electrical bakery bakers pharmacy pharma medicine medicines medical hall
restaurant hotel cafe tea stall general grocery groceries mobile phone phones telecom computer
computers hardware furniture cloth cloths clothing fashion fashions garments garment shoe shoes
laundry dry cleaner cleaners barber hair cutting gift gifts cosmetics cosmetic sweets sweet meat
fish fruit fruits vegetable vegetables mini super mart center centre corner point kitchen food
foods juice coffee atm booth repair repairs service servicing workshop garage motor motors car
bike auto parts decorator printing press photocopy photostat library book books stationery
stationary optics optical dental clinic diagnostic jewellers jewellery jewelry glass aluminium
tiles sanitary paint variety varieties departmental department superstore supershop house
the and of a n dokan ghor bitan bhandar enterprise traders trading agency store's shop's police box
""".split())


def generic(text):
    words = re.findall(r"[a-z]+", unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower())
    return bool(words) and all(w in TRADE for w in words)


# "135# House", "House No 12", "Plot 4/A": an address, not a name.
HOUSE = re.compile(r"^(?=.*\d)(?:[\d/#.,-]+|house|home|road|plot|no|flat|block|holding|\s)+$", re.I)

# overture's basic categories that name a storefront, and their sign style.
OVERTURE = {
    "restaurant": "food",
    "fast_food_restaurant": "food",
    "food_court": "food",
    "cafe": "cafe",
    "coffee_shop": "cafe",
    "tea_room": "cafe",
    "juice_bar": "cafe",
    "smoothie_juice_bar": "cafe",
    "embassy": "civic",
    "lodging": "hotel",
    "bakery": "sweets",
    "dessert_shop": "sweets",
    "candy_store": "sweets",
    "ice_cream_shop": "sweets",
    "pharmacy": "pharmacy",
    "drugstore": "pharmacy",
    "hospital": "health",
    "clinic": "health",
    "medical_center": "health",
    "dentist": "health",
    "diagnostic_center": "health",
    "bank": "bank",
    "bank_or_credit_union": "bank",
    "supermarket": "grocery",
    "grocery_store": "grocery",
    "convenience_store": "grocery",
    "department_store": "grocery",
    "fashion_and_apparel_store": "garment",
    "clothing_store": "garment",
    "shoe_store": "garment",
    "jewelry_store": "garment",
    "beauty_salon": "garment",
    "electronics_store": "tech",
    "mobile_phone_store": "tech",
    "computer_store": "tech",
    "hotel": "hotel",
    "shopping_mall": "mall",
    "shopping_center": "mall",
    "gas_station": "fuel",
}


def survey(lon, lat):
    return ((ORIGIN[0] - lat) * SOUTH, (lon - ORIGIN[1]) * EAST)


def inside(s, e, bounds=STORES):
    return bounds[0] <= s <= bounds[2] and bounds[1] <= e <= bounds[3]


def tidy(text):
    text = re.sub(r"\s+", " ", (text or "").replace("_", " ")).strip(" -,.;")
    # "Bank PLC, Public sector bank, Branch" and "Bank | Branch" keep the name itself.
    text = re.split(r"\s*[|;]\s*", text)[0]
    head = text.split(",")[0].strip()
    if len(head) >= 4:
        text = head
    if len(text) > 34:
        text = re.sub(r"\s*\([^)]*\)", "", text).strip() or text
    if text and text == text.lower() and LATIN.match(text):
        text = " ".join(w[:1].upper() + w[1:] for w in text.split(" "))
    if len(text) > 44:
        text = text[:45].rsplit(" ", 1)[0].rstrip(" -,&")
    return text.strip(" -,.;")


def names(tags):
    """the english and bangla names a sign shows. either may be empty."""
    en = bn = ""
    for key in ("name:en", "name", "brand:en", "brand"):
        text = tidy(tags.get(key))
        if text and LATIN.match(text):
            en = text
            break
    for key in ("name:bn", "name", "brand:bn"):
        text = tidy(tags.get(key))
        if text and BENGALI.search(text):
            bn = text
            break
    if en.lower() in GENERIC or ADDRESS.match(en) or HOUSE.match(en) or "mapper" in en.lower() or generic(en):
        en = ""
    if bn and not en and HOUSE.match(tags.get("name:en", "")):
        bn = ""
    return en, bn


def category(tags):
    amenity, shop, office = tags.get("amenity"), tags.get("shop"), tags.get("office")
    if amenity in AMENITY:
        return AMENITY[amenity], f"amenity={amenity}"
    if shop and shop not in ("no", "vacant", "closed"):
        return SHOP.get(shop, "shop"), f"shop={shop}"
    if office and office != "no":
        return OFFICE.get(office, "office"), f"office={office}"
    if tags.get("tourism") in ("hotel", "guest_house", "hostel", "motel"):
        return "hotel", "tourism=" + tags["tourism"]
    if tags.get("craft") in ("tailor", "dressmaker", "jeweller", "shoemaker"):
        return "garment", "craft=" + tags["craft"]
    if tags.get("healthcare") and tags.get("healthcare") != "no":
        return "health", "healthcare=" + tags["healthcare"]
    if tags.get("brand"):
        return "shop", "brand"
    return None, None


class Reader(osmium.SimpleHandler):
    """businesses as points, named buildings as outlines, in survey metres."""

    def __init__(self):
        super().__init__()
        self.places, self.buildings = [], []

    def keep(self, obj, tags, point, outline=None):
        if not inside(*point):
            return
        en, bn = names(tags)
        if not en and not bn:
            return
        style, tag = category(tags)
        record = {
            "osm": obj,
            "en": en,
            "bn": bn,
            "street": tidy(tags.get("addr:street")),
            "brand": tidy(tags.get("brand")),
            "point": point,
        }
        if style:
            self.places.append(record | {"style": style, "tag": tag})
        building = tags.get("building")
        if outline is not None and building and building not in ("no", "roof"):
            levels = re.match(r"\d+", tags.get("building:levels", ""))
            height = re.match(r"[\d.]+", tags.get("height", ""))
            self.buildings.append(
                record
                | {
                    "outline": outline,
                    "kind": building,
                    "mall": tags.get("shop") == "mall" or tags.get("amenity") == "marketplace",
                    "height": float(height.group()) if height else int(levels.group()) * 3.2 if levels else 0,
                }
            )

    def node(self, n):
        if n.location.valid() and n.tags:
            self.keep("n%d" % n.id, n.tags, survey(n.location.lon, n.location.lat))

    def area(self, a):
        tags = a.tags
        if not ("name" in tags or "name:en" in tags):
            return
        if not any(k in tags for k in ("shop", "amenity", "office", "tourism", "craft", "healthcare", "brand", "building")):
            return
        try:
            ring = next(iter(a.outer_rings()))
        except StopIteration:
            return
        pts = [survey(n.lon, n.lat) for n in ring if n.location.valid()]
        if len(pts) < 4:
            return
        shape = Polygon(pts).buffer(0)
        if shape.is_empty or shape.area < 12:
            return
        c = shape.representative_point()
        oid = ("w%d" if a.from_way() else "r%d") % a.orig_id()
        self.keep(oid, tags, (c.x, c.y), shape)


def read_osm(pbf):
    with TemporaryDirectory() as work:
        clip = Path(work) / "stores.osm.pbf"
        subprocess.run(
            [
                "osmium", "extract", "-b",
                f"{LON_MIN - 0.002},{LAT_MIN - 0.002},{LON_MAX + 0.002},{LAT_MAX + 0.002}",
                "-s", "complete_ways", str(pbf), "-o", str(clip), "--overwrite",
            ],
            check=True,
        )
        tagged = Path(work) / "tagged.osm.pbf"
        subprocess.run(
            [
                "osmium", "tags-filter", str(clip),
                "nwr/shop", "nwr/amenity", "nwr/office", "nwr/tourism", "nwr/craft",
                "nwr/healthcare", "nwr/brand", "w/building", "r/building",
                "-o", str(tagged), "--overwrite",
            ],
            check=True,
        )
        reader = Reader()
        reader.apply_file(str(tagged), locations=True)
    return reader


def fold(text):
    return re.sub(r"[^a-z0-9ঀ-৿]+", " ", text.lower()).strip()


def similar(a, b):
    a, b = set(fold(a).split()), set(fold(b).split())
    return bool(a and b) and len(a & b) / min(len(a), len(b)) >= 0.6


# banani's shopping streets, gulshan avenue and gulshan 2 north (roads 55 to 104):
# the streets matched most closely, in
# survey metres (south, east). overture's mid-confidence rows are mostly real there.
FOCUS = [box(-1650, -1700, -1050, -700), box(-1600, -350, 50, 150), box(-2700, -1100, -1500, 300)]
ELSEWHERE = re.compile(
    r"cox'?s bazar|chittagong|chattogram|sylhet|khulna|rajshahi|barishal|rangpur|comilla|"
    r"narayanganj|gazipur|savar|uttara|mirpur|dhanmondi|bashundhara|mohammadpur|motijheel|"
    r"wari|old dhaka|purbachal|kolkata|india|thailand|bangkok|singapore|malaysia",
    re.I,
)
AREA_SUFFIX = re.compile(r"[\s,(-]+(gulshan|banani)(\s*(avenue|ave|-?\s*\d+|branch|outlet))?\)?$", re.I)


# areas for the coverage report, in survey metres (south, east).
AREAS = {
    "Gulshan 1": box(-500, -400, 300, 400),
    "Gulshan 2 north (Road 69)": box(-2655, -846, -2322, -387),
    "Banani": box(-1650, -1700, -1050, -700),
    "Hatirjheel": box(1100, -1900, 1550, -500),
}


SOLE = {"hotel", "mall", "school", "worship", "civic"}


def focus(point):
    return any(zone.contains(Point(point)) for zone in FOCUS)


def read_overture(path, osm_places):
    """overture places that fill gaps: storefront categories, confident, not already in osm.

    returns the kept rows, the drop counts, and every row's point with its fate,
    so per-area coverage can say why an area is thin."""
    if not path:
        return [], Counter(), []
    import pyarrow.parquet as pq

    rows = pq.read_table(path).to_pylist()
    index = STRtree([Point(p["point"]) for p in osm_places])
    kept, dropped, fates = [], Counter(), []
    for row in rows:
        lon = (row["bbox"]["xmin"] + row["bbox"]["xmax"]) / 2
        lat = (row["bbox"]["ymin"] + row["bbox"]["ymax"]) / 2
        point = survey(lon, lat)
        if not inside(*point):
            continue
        reason, record = overture_row(row, point, index, osm_places)
        fates.append((point, reason, record))
        if record:
            kept.append(record)
        else:
            dropped[reason] += 1
    return kept, dropped, fates


def overture_row(row, point, index, osm_places):
    style = OVERTURE.get(row.get("basic_category"))
    if not style:
        return "category", None
    least = 0.65 if focus(point) else 0.9
    if (row.get("confidence") or 0) < least or row.get("operating_status") not in (None, "open"):
        return "confidence", None
    datasets = [s["dataset"] for s in row.get("sources") or [] if s["dataset"] != "Overture"]
    licences = {s.get("license") for s in row.get("sources") or []}
    # keep the cdla-permissive and cc0 rows; foursquare's apache rows are left out.
    if not licences <= {"CDLA-Permissive-2.0", "CC0-1.0"}:
        return "licence", None
    primary = tidy((row.get("names") or {}).get("primary"))
    # a page named for another part of the country is in the wrong place.
    if ELSEWHERE.search(primary):
        return "elsewhere", None
    primary = AREA_SUFFIX.sub("", primary).strip(" -,") or primary
    en = primary if primary and LATIN.match(primary) else ""
    bn = primary if primary and BENGALI.search(primary) else ""
    if not en and not bn or en.lower() in GENERIC or generic(en):
        return "name", None
    near = index.query(Point(point).buffer(45))
    if any(
        similar(osm_places[i]["en"] or osm_places[i]["bn"], primary)
        or math.dist(osm_places[i]["point"], point) < 4
        # a hotel, mall, school, mosque or embassy holds its building alone: another
        # name for the same kind next door is a rename osm has not caught (osm-fixes.md).
        or style in SOLE and osm_places[i]["style"] == style and math.dist(osm_places[i]["point"], point) < 40
        for i in near
    ):
        return "in osm", None
    brand = ((row.get("brand") or {}).get("names") or {}).get("primary") or ""
    return "kept", {
        "osm": None,
        "overture": row["id"],
        "source": datasets[0] if datasets else "Overture",
        "en": en,
        "bn": bn,
        "street": "",
        "brand": tidy(brand),
        "point": point,
        "style": style,
        "tag": "overture=" + row["basic_category"],
    }


# ------------------------------------------------------------------ the walls


class Walls:
    """street-facing walls of the buildings the game draws, in survey metres."""

    def __init__(self):
        self.shapes, self.heights, self.ids, self.zone = [], [], [], []
        self.roads, self.road_names = [], []

    def add(self, shape, height, key, zone):
        self.shapes.append(orient(shape, 1.0))
        self.heights.append(height)
        self.ids.append(key)
        self.zone.append(zone)

    def finish(self):
        self.index = STRtree(self.shapes)
        self.road_index = STRtree(self.roads)
        self.solid = union_all(self.shapes)
        prepare(self.solid)
        self.roadway = union_all([r.buffer(w / 2) for r, w in zip(self.roads, self.widths)])
        prepare(self.roadway)
        self.faces = {}

    def building_for(self, point, reach):
        p = Point(point)
        hits = [i for i in self.index.query(p, predicate="intersects") if self.zone[i] != "landmark"]
        if hits:
            return min(hits, key=lambda i: self.shapes[i].area)
        near = [i for i in self.index.query(p, predicate="dwithin", distance=reach) if self.zone[i] != "landmark"]
        if not near:
            return None
        return min(near, key=lambda i: (self.shapes[i].distance(p), i))

    def facades(self, i):
        """[(a, b, outward normal, length, street name)] for walls that face a road."""
        if i in self.faces:
            return self.faces[i]
        out = []
        ring = list(self.shapes[i].exterior.coords)
        for a, b in zip(ring, ring[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dy)
            if length < 2.6:
                continue
            nx, ny = dy / length, -dx / length
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            if self.solid.contains(Point(mid[0] + nx * 1.3, mid[1] + ny * 1.3)):
                continue
            ray = LineString([mid, (mid[0] + nx * 24, mid[1] + ny * 24)])
            if not self.roadway.intersects(ray):
                continue
            # a closer building across the ray hides the wall from the street.
            hit = self.roadway.intersection(ray)
            gap = Point(mid).distance(hit)
            blocker = LineString([(mid[0] + nx * 1.3, mid[1] + ny * 1.3), (mid[0] + nx * max(1.4, gap - 0.5), mid[1] + ny * max(1.4, gap - 0.5))])
            if gap > 2 and self.solid.intersects(blocker):
                continue
            roads = self.road_index.query(ray, predicate="intersects")
            street = min(roads, key=lambda r: self.roads[r].distance(Point(mid)), default=None)
            # a wall faces a street only if it runs along it. an end wall whose ray runs
            # down the pavement to a far crossing is not a shopfront.
            if street is not None:
                road = self.roads[street]
                t = road.project(Point(mid))
                p1, p2 = road.interpolate(max(0, t - 2)), road.interpolate(min(road.length, t + 2))
                tx, ty = p2.x - p1.x, p2.y - p1.y
                along = math.hypot(tx, ty)
                if along > 0.5 and abs(dx * tx + dy * ty) / (length * along) < 0.6:
                    continue
            out.append((a, b, (nx, ny), length, self.road_names[street] if street is not None else "", gap))
        self.faces[i] = out
        return out


# landmark models that read as named buildings: their names go on the roof.
NAMED_MODELS = {"police-plaza", "bashundhara-city", "sonargaon", "intercontinental", "jamuna-future-park"}


def landmark_plan():
    """the plan stage.mjs builds the district with: osm ways the landmark models
    replace, and each model's footprint, height and plot (world south, west)."""
    bun = shutil.which("bun")
    if not bun:
        print("bun not found: placing signs without the landmark plan", file=sys.stderr)
        return {"osm": [], "sites": []}
    out = subprocess.run([bun, str(HERE / "plan.mjs")], check=True, capture_output=True, text=True).stdout
    return json.loads(out)


def survey_ring(ring):
    return Polygon([(x, -z) for x, z in ring]).buffer(0)


def district_walls(walls, plan):
    """dhaka.json footprints with the road clearance stage.mjs cuts out of them."""
    data = json.loads((DHAKA / "dhaka.json").read_text())
    area = box(*data["bounds"])
    roads = [r for r in data["roads"] if area.intersects(LineString(r["points"]))]
    roadway = union_all([LineString(r["points"]).buffer(r["width"] / 2, quad_segs=4) for r in roads])
    clearance = roadway.buffer(1.2)
    extent = area.buffer(95, join_style="mitre")
    # as stage.mjs: the models' ways are dropped and their plots carved out of the rest.
    replaced = set(plan["osm"])
    plots = [survey_ring(site["plot"]) for site in plan["sites"] if site["plot"]]
    reserved = union_all(plots) if plots else Polygon()
    for b in data["buildings"]:
        if len(b["points"]) < 3 or b["id"] in replaced:
            continue
        shape = Polygon(b["points"]).buffer(0)
        if shape.area < 15 or not extent.intersects(shape) and b["height"] < 35:
            continue
        if not area.intersects(shape):
            continue
        if reserved.intersects(shape):
            shape = shape.difference(reserved.buffer(0.15))
        if clearance.intersects(shape):
            shape = shape.difference(clearance)
        geoms = getattr(shape.simplify(0.28 if CORE.intersects(shape) else 0.65), "geoms", None)
        for piece in geoms or [shape.simplify(0.28 if CORE.intersects(shape) else 0.65)]:
            if isinstance(piece, Polygon) and piece.area > 14 and piece.area / piece.length > 0.35:
                walls.add(Polygon(piece.exterior), b["height"] or 12, ("d", b["id"], b.get("name", "")), "district")
    for r in roads:
        walls.roads.append(LineString(r["points"]))
        walls.road_names.append(r["name"])
        walls.widths.append(r["width"])
    return data


def landmark_walls(walls, plan):
    """the models' footprints, for blocking and rooftop names. businesses never snap to them."""
    for site in plan["sites"]:
        if site["id"] in NAMED_MODELS:
            walls.add(orient(survey_ring(site["footprint"]), 1.0), site["height"], ("l", site["id"], site["name"]), "landmark")


def regional_walls(walls):
    """the regional oriented boxes outside the district, as polygons in survey metres."""
    world = json.loads(gzip.open(DHAKA / "region/world.json.gz").read())
    north, east, south, west = STORES[0] - 200, STORES[1] - 200, STORES[2] + 200, STORES[3] + 200
    for k, (x, z, w, d, h, a) in enumerate(world["buildings"]):
        s, e = x, -z
        if not (north < s < south and east < e < west) or inside(s, e, DISTRICT):
            continue
        c, sn = math.cos(a), math.sin(a)
        # the box's w axis is (cos a, sin a) in game (x, z); d is (-sin a, cos a).
        corners = []
        for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            gx = x + c * w / 2 * u - sn * d / 2 * v
            gz = z + sn * w / 2 * u + c * d / 2 * v
            corners.append((gx, -gz))
        walls.add(Polygon(corners), h, ("r", k, ""), "region")
    for name, width, layer, _, flat in world["roads"]:
        if layer != 0:
            continue
        pts = [(flat[i], -flat[i + 1]) for i in range(0, len(flat), 2)]
        if len(pts) < 2:
            continue
        line = LineString(pts)
        minx, miny, maxx, maxy = line.bounds
        if maxx < north or minx > south or maxy < east or miny > west:
            continue
        walls.roads.append(line)
        walls.road_names.append(name)
        walls.widths.append(width)


# ------------------------------------------------------------------ placement

FLOOR, BASE = 3.3, 2.7


def sign_size(en, bn, wide=False):
    chars = max(len(en), len(bn) * 0.85, 4)
    width = 1.2 + 0.28 * chars
    # a dhaka fascia is about a shopfront wide: 2.4 to 6.5 m, a mall's up to 8.5 m.
    return min(6.5, max(2.4, width)) if not wide else min(8.5, max(3.2, width))


def roof_size(text, wall):
    chars = max(len(text), 5)
    width = min(wall * 0.88, 1.25 * chars, 42)
    height = max(1.1, min(3.6, width / chars * 1.45))
    return width, height


def street_match(street, road):
    return bool(street) and bool(road) and similar(street, road)


def place_signs(walls, places, buildings):
    """pack each building's businesses along its street walls, floor by floor."""
    by_wall = defaultdict(list)
    stats = Counter()
    for p in places:
        i = walls.building_for(p["point"], 22 if walls_zone(p) == "district" else 30)
        if i is None:
            stats["no building"] += 1
            p["why"] = "no building"
            continue
        faces = walls.facades(i)
        if not faces:
            stats["no street wall"] += 1
            p["why"] = "no street wall"
            continue
        pt = Point(p["point"])

        def score(f):
            a, b, _, _, road, gap = f
            return LineString([a, b]).distance(pt) + gap * 0.3 - (18 if street_match(p["street"], road) else 0)

        f = min(range(len(faces)), key=lambda k: (score(faces[k]), k))
        by_wall[i, f].append(p)
    signs, packing, overflow = [], {}, []

    def wall(key):
        """a wall's geometry and its per-floor taken spans, kept across passes."""
        if key not in packing:
            i, f = key
            a, b, n, length, _, _ = walls.facades(i)[f]
            height = walls.heights[i]
            floors = max(1, min(6, int((height - 1.2 - BASE) / FLOOR) + 1))
            packing[key] = (a, b, n, length, height, [[] for _ in range(floors)])
        return packing[key]

    def put(key, p):
        """place p on wall key, or return why not."""
        a, b, (nx, ny), length, height, used = wall(key)
        w = min(sign_size(p["en"], p["bn"], p["style"] == "mall"), length - 0.4)
        if w < 2.0:
            return "wall too short"
        h = max(0.7, min(1.0, w / 5))
        ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        along = (p["point"][0] - a[0]) * ux + (p["point"][1] - a[1]) * uy
        spot = None
        for floor in range(len(used)):
            if BASE + floor * FLOOR + h > height - 0.4:
                break
            spot = free(used[floor], min(max(along, 0.2 + w / 2), length - 0.2 - w / 2), w, length)
            if spot is not None:
                used[floor].append((spot - w / 2, spot + w / 2))
                break
        if spot is None:
            return "wall full"
        cx, cy = a[0] + ux * spot + nx * 0.16, a[1] + uy * spot + ny * 0.16
        signs.append({"p": p, "x": cx, "y": BASE + floor * FLOOR, "e": cy, "n": (nx, ny), "w": w, "h": h,
                      "roof": False, "building": walls.ids[key[0]], "top": height})
        return None

    # malls and banks first, then larger businesses, so the ground floor holds the best known.
    rank = {"mall": 0, "bank": 1, "hotel": 1, "health": 2, "tower": 4}
    for key, group in sorted(by_wall.items(), key=lambda kv: (str(walls.ids[kv[0][0]]), kv[0][1])):
        for p in sorted(group, key=lambda p: (rank.get(p["style"], 3), p["osm"] is None, p["en"] or p["bn"])):
            why = put(key, p)
            if why:
                overflow.append((key, p, why))
    # a full wall spills onto the building's other street walls, the nearest first.
    for key, p, why in overflow:
        i = key[0]
        others = sorted(
            (LineString(f[:2]).distance(Point(p["point"])), k)
            for k, f in enumerate(walls.facades(i))
            if (i, k) != key
        )
        for _, k in others:
            why = put((i, k), p)
            if not why:
                stats["spilled to another wall"] += 1
                break
        if why:
            stats[why] += 1
            p["why"] = why
    return signs, stats


def squash(text):
    """a name reduced to letters and digits: "QD's" and "QDs", "Délifrance" and "DELIFRANCE"."""
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode() or text
    return re.sub(r"[^a-z0-9ঀ-৿]", "", plain.lower())


def merge_twins(found):
    """one business mapped twice (two osm nodes, or osm and overture) keeps one entry:
    the same squashed name within 80 m. osm wins over overture, then the lower id."""
    keep, merged = [], 0
    index = defaultdict(list)
    for p in sorted(found, key=lambda p: (p["osm"] is None, str(p["osm"] or p.get("overture")))):
        key = squash(p["en"] or p["bn"])
        if any(math.dist(q["point"], p["point"]) < 80 for q in index[key]):
            merged += 1
            continue
        index[key].append(p)
        keep.append(p)
    return keep, merged


def walls_zone(p):
    return "district" if inside(*p["point"], DISTRICT) else "region"


def free(taken, centre, w, length):
    """the nearest centre to `centre` where a sign of width w fits, or None."""
    lo, hi = 0.2 + w / 2, length - 0.2 - w / 2
    if lo > hi:
        return None
    options = [centre] + [e + 0.25 + w / 2 for _, e in taken] + [s - 0.25 - w / 2 for s, _ in taken]
    for c in sorted(options, key=lambda c: (abs(c - centre), c)):
        if lo <= c <= hi and all(c + w / 2 + 0.2 <= s or c - w / 2 - 0.2 >= e for s, e in taken):
            return c
    return None


TALL = re.compile(r"tower|plaza|cent(er|re)|complex|mall|market|bhaban|bhavan|city|square|hospital|hotel|house of|heights|trade|bank|university|college|mosque|masjid", re.I)


def building_names(walls, buildings):
    """lettering for named towers and malls: along the roof, or over the entrance."""
    signs, stats, seen = [], Counter(), set()
    # one complex mapped as several footprints with one name ("Bulu Ocean Tower" is
    # four) gets one name: the largest footprint carries it.
    named = defaultdict(list)
    for bld in buildings:
        named[fold(bld["en"] or bld["bn"])].append(bld)
    twins = set()
    for group in named.values():
        group.sort(key=lambda b: (-b["outline"].area, b["osm"]))
        for k, bld in enumerate(group):
            if any(bld["outline"].distance(big["outline"]) < 600 for big in group[:k] if big["osm"] not in twins):
                twins.add(bld["osm"])
    for bld in sorted(buildings, key=lambda b: b["osm"]):
        text = bld["en"] or bld["bn"]
        if bld["osm"] in twins:
            stats["same name nearby"] += 1
            continue
        if not text or ADDRESS.match(text) or bld["kind"] in ("house", "residential", "detached", "hut", "shed", "garage", "construction") and not TALL.search(text):
            stats["house"] += 1
            continue
        i = walls.building_for(bld["outline"].representative_point().coords[0], 6)
        if i is None or (i, fold(text)) in seen:
            stats["no wall"] += 1
            continue
        seen.add((i, fold(text)))
        faces = walls.facades(i)
        if not faces:
            stats["no street wall"] += 1
            continue
        height = walls.heights[i]
        # the longest wall facing the widest road carries the name.
        k = max(range(len(faces)), key=lambda k: (faces[k][3] - faces[k][5] * 0.5, -k))
        a, b, (nx, ny), length, _, _ = faces[k]
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        tall = height >= 22 or TALL.search(text) and height >= 14
        p = {"osm": bld["osm"], "en": bld["en"], "bn": bld["bn"], "style": "mall" if bld["mall"] else "tower", "tag": "building=" + bld["kind"], "brand": "", "street": "", "point": (mx, my)}
        if tall and length >= 7:
            w, h = roof_size(max(bld["en"], bld["bn"], key=len), length)
            signs.append({"p": p, "x": mx + nx * 0.05, "e": my + ny * 0.05, "y": height + 0.25, "n": (nx, ny), "w": w, "h": h, "roof": True, "building": walls.ids[i], "top": height})
            stats["roof"] += 1
        else:
            stats["entrance"] += 1
            signs.append(p | {"entrance": True})
    return signs, stats


def roof_sign(walls, i, p):
    """lettering along the roof of building i, on its longest wall facing the widest road."""
    faces = walls.facades(i)
    if not faces:
        return None
    height = walls.heights[i]
    k = max(range(len(faces)), key=lambda k: (faces[k][3] - faces[k][5] * 0.5, -k))
    a, b, (nx, ny), length, _, _ = faces[k]
    if length < 7:
        return None
    mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    w, h = roof_size(max(p["en"], p["bn"], key=len), length)
    return {"p": p | {"point": (mx, my)}, "x": mx + nx * 0.05, "e": my + ny * 0.05, "y": height + 0.25, "n": (nx, ny), "w": w, "h": h, "roof": True, "building": walls.ids[i], "top": height}


def model_names(walls):
    """rooftop names on the landmark models that stand for named buildings."""
    out = []
    for i, zone in enumerate(walls.zone):
        if zone != "landmark":
            continue
        _, site, name = walls.ids[i]
        sign = roof_sign(walls, i, {"osm": "l:" + site, "en": name, "bn": "", "style": "tower", "tag": "landmark", "brand": "", "street": ""})
        if sign:
            out.append(sign)
    return out


# businesses that name the tower they fill, by osm tag, in order of preference.
TENANTS = {"tourism=hotel": 0, "shop=mall": 1, "amenity=hospital": 2}


def tower_names(walls, placed, roofs):
    """a tall building with no name of its own (an open buildings gap-fill tower,
    say) takes the name of the hotel, mall or hospital that fills it."""
    named = {s["building"] for s in roofs}
    best = {}
    for s in placed:
        p, key = s["p"], s["building"]
        if p.get("tag") not in TENANTS or key in named or s["top"] < 30:
            continue
        # overture positions can be off by a block, so only osm businesses name towers here.
        if p["osm"] is None:
            continue
        rank = (TENANTS[p["tag"]], str(p["osm"]))
        if key not in best or rank < best[key][0]:
            best[key] = (rank, p)
    out = []
    index = {key: i for i, key in enumerate(walls.ids)}
    for key, (_, p) in sorted(best.items(), key=lambda kv: str(kv[0])):
        sign = roof_sign(walls, index[key], p)
        if sign:
            out.append(sign)
    return out


# dhaka.json gives open buildings gap-fill footprints ids from 9e12 up.
GAP_FILL = 9_000_000_000_000


def hotel_towers(walls, placed, roofs):
    """the tallest towers missing from osm come from open buildings, unnamed. a
    big hotel is the likeliest tenant of one: each gap-fill tower of 60 m or more
    takes the nearest overture hotel within 120 m (its point can be a block off),
    one to one, and the hotel moves there from its fascia, so it still stands on
    one building. this is how the banani sheraton finds its tower."""
    taken = {s["building"] for s in roofs}
    towers = [
        i for i, key in enumerate(walls.ids)
        if walls.zone[i] == "district" and key[1] >= GAP_FILL and walls.heights[i] >= 60 and key not in taken
    ]
    hotels = [s for s in placed if s["p"]["osm"] is None and s["p"]["style"] == "hotel"]
    pairs = sorted(
        (walls.shapes[i].distance(Point(s["p"]["point"])), str(walls.ids[i]), str(s["p"]["overture"]), i, k)
        for i in towers
        for k, s in enumerate(hotels)
        if walls.shapes[i].distance(Point(s["p"]["point"])) < 120
    )
    used_towers, used_hotels, out = set(), set(), []
    for _, _, _, i, k in pairs:
        if walls.ids[i] in used_towers or k in used_hotels:
            continue
        sign = roof_sign(walls, i, hotels[k]["p"])
        if sign:
            used_towers.add(walls.ids[i])
            used_hotels.add(k)
            out.append(sign)
    moved = {id(hotels[k]) for k in used_hotels}
    return out, [s for s in placed if id(s) not in moved]


def compact(signs, entrances):
    """stores.json: shared name table and flat sign rows in game metres."""
    table, index = [], {}

    def name(en, bn):
        key = (en, bn)
        if key not in index:
            index[key] = len(table)
            table.append([en, bn] if bn else [en])
        return index[key]

    rows, ids = [], []
    for s in sorted(signs, key=lambda s: (round(s["x"], 1), round(s["e"], 1), s["y"])):
        p = s["p"]
        ids.append([p.get("osm") or "o:" + p["overture"], "%s%s" % s["building"][:2]])
        nx, ny = s["n"]
        # game axes: x south, z west. the wall normal turns the same way.
        yaw = math.atan2(nx, -ny)
        rows.append(
            [
                round(s["x"], 1),
                round(-s["e"], 1),
                round(s["y"], 1),
                round(yaw, 2),
                round(s["w"], 1),
                round(s["h"], 1),
                1 if s["roof"] else 0,
                S[s["p"]["style"]],
                name(s["p"]["en"], s["p"]["bn"]),
            ]
        )
    return table, rows, ids


def main():
    pbf = Path(sys.argv[1])
    parquet = sys.argv[2] if len(sys.argv) > 2 else None
    osm = read_osm(pbf)
    places = osm.places
    # named osm buildings of a single-occupant kind also count as already mapped.
    kinds = {"hotel": "hotel", "mosque": "worship", "temple": "worship", "church": "worship",
             "school": "school", "university": "school", "college": "school", "government": "civic"}
    held = [b | {"style": "mall" if b["mall"] else kinds[b["kind"]]} for b in osm.buildings if b["mall"] or b["kind"] in kinds]
    overture, dropped, fates = read_overture(parquet, places + held)
    walls = Walls()
    walls.widths = []
    plan = landmark_plan()
    district_walls(walls, plan)
    landmark_walls(walls, plan)
    regional_walls(walls)
    walls.finish()
    # a business inside a landmark model's footprint or plot has no wall of its own
    # to hang on; the model carries its name instead.
    modelled = union_all([survey_ring(site["plot"] or site["footprint"]).buffer(3) for site in plan["sites"]])
    prepare(modelled)
    inside_model = [p for p in places if modelled.contains(Point(p["point"]))]
    places = [p for p in places if not modelled.contains(Point(p["point"]))]
    models = [site["name"] for site in plan["sites"]]
    overture = [p for p in overture if not modelled.contains(Point(p["point"])) and not any(similar(p["en"] or p["bn"], m) for m in models)]
    osm.buildings = [b for b in osm.buildings if not modelled.contains(b["outline"].representative_point())]
    named, bstats = building_names(walls, osm.buildings)
    roof = [s for s in named if s.get("roof")]
    # a building whose name is also a mapped business keeps one sign, the business's.
    known = {fold(p["en"] or p["bn"]) for p in places}
    entrance = [e for e in named if e.get("entrance") and fold(e["en"] or e["bn"]) not in known]
    # one packing pass per wall, so shop fascias and entrance names never overlap.
    candidates, twins = merge_twins(places + overture + entrance)
    wall_signs, stats = place_signs(walls, candidates, osm.buildings)
    stats["mapped twice"] = twins
    stats["inside a landmark model"] = len(inside_model)
    roof += model_names(walls) + tower_names(walls, wall_signs, roof)
    hotels, wall_signs = hotel_towers(walls, wall_signs, roof)
    roof += hotels
    stats["hotel names moved to towers"] = len(hotels)
    signs = wall_signs + roof
    table, rows, ids = compact(signs, entrance)
    # the streets to match most closely: how much of what is mapped there got a sign.
    data = json.loads((DHAKA / "dhaka.json").read_text())
    corridors = {
        "Gulshan Avenue": ["Gulshan Avenue"],
        "Banani (Road 11, Kamal Ataturk Avenue)": ["Road 11", "Kamal Ataturk Avenue"],
    }
    streets = {}
    for label, wanted in corridors.items():
        zone = union_all([LineString(r["points"]).buffer(45) for r in data["roads"] if r["name"] in wanted])
        prepare(zone)
        mine = [p for p in places + overture + entrance if zone.contains(Point(p["point"]))]
        streets[label] = {
            "mapped": len(mine),
            "placed": sum("why" not in p for p in mine),
            "unplaced": dict(Counter(p["why"] for p in mine if "why" in p)),
        }
    # distinct real businesses per km² where the user looks, and why overture is thin there.
    areas = {}
    for label, zone in AREAS.items():
        km2 = zone.area / 1e6
        inside_zone = lambda p: zone.contains(Point(p))
        osm_here = {p["osm"] for p in places if inside_zone(p["point"])}
        placed = {s["p"].get("osm") or s["p"].get("overture") for s in signs if not s["roof"] and inside_zone(s["p"]["point"])}
        fate = Counter(reason for point, reason, _ in fates if inside_zone(point))
        unplaced = Counter(r["why"] for _, reason, r in fates if r and inside_zone(r["point"]) and "why" in r)
        areas[label] = {
            "km2": round(km2, 3),
            "osm businesses": len(osm_here),
            "overture rows": sum(fate.values()),
            "overture kept": fate["kept"],
            "overture dropped": {k: v for k, v in fate.items() if k != "kept"},
            "overture kept but not placed": dict(unplaced),
            "signed businesses": len(placed),
            "signed per km2": round(len(placed) / km2),
        }
    (HERE / "ids.json").write_text(json.dumps(ids, separators=(",", ":")) + "\n")
    counts = Counter()
    for s in signs:
        p = s["p"]
        source = "osm" if p.get("osm") else "overture:" + p.get("source", "")
        zone = "district" if inside(s["x"], s["e"], DISTRICT) else "region"
        counts[f"{source} {zone} {STYLES[S[p['style']]]}{' roof' if s['roof'] else ''}"] += 1
    result = {
        "attribution": (
            "© OpenStreetMap contributors, ODbL 1.0. Overture Maps Foundation Places "
            "(Meta, Microsoft and others), CDLA Permissive 2.0."
        ),
        "styles": STYLES,
        "names": table,
        # each sign row holds these, in this order. style and name index the tables above.
        "columns": ["x", "z", "y", "yaw", "width", "height", "roof", "style", "name"],
        "signs": rows,
    }
    out = DHAKA / "deck/stores.json"
    out.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    summary = {
        "osm places": len(places),
        "osm named buildings": len(osm.buildings),
        "overture kept": len(overture),
        "overture dropped": dict(dropped),
        "signs": len(rows),
        "names": len(table),
        "unplaced shops": dict(stats),
        "buildings": dict(bstats),
        "streets": streets,
        "areas": areas,
        "bytes": out.stat().st_size,
    }
    (HERE / "counts.json").write_text(json.dumps({"summary": summary, "by source, zone and style": dict(sorted(counts.items()))}, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
