# /// script
# requires-python = ">=3.12"
# dependencies = ["s2sphere==0.2.5"]
# ///
"""fetch google open buildings v3 footprints around the dhaka district.

usage: uv run scene/dhaka/region/footprints.py CACHE

streams the dataset's public s2 level-4 tile (no account or key) and keeps the
polygons inside the district's collection extent with confidence >= 0.75 and
at least 40 m2, as CACHE/openbuildings-v3.csv (latitude, longitude, area,
confidence, wkt). the dataset is offered under cc by 4.0 or odbl 1.0; the game
takes the odbl option so its survey stays one odbl database with osm. the raw
tile is streamed and never stored. collect.py adds the polygons that osm lacks.
"""

import csv
import gzip
import sys
import urllib.request
from pathlib import Path

import s2sphere

csv.field_size_limit(1 << 26)
BUCKET = "https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip"
CONFIDENCE = 0.75
AREA = 40
# collect.py's EXTENT (the district rectangle plus 400 m), in degrees, padded.
LAT = (23.7806 - 1950 / 111100 - 0.002, 23.7806 + 3300 / 111100 + 0.002)
LON = (90.4168 - 2150 / 101900 - 0.002, 90.4168 + 2350 / 101900 + 0.002)


def tiles():
    tokens = set()
    for lat in LAT:
        for lon in LON:
            cell = s2sphere.CellId.from_lat_lng(s2sphere.LatLng.from_degrees(lat, lon)).parent(4)
            tokens.add(cell.to_token())
    return sorted(tokens)


def fetch(cache):
    out = Path(cache) / "openbuildings-v3.csv"
    kept = seen = 0
    with out.open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["latitude", "longitude", "area", "confidence", "wkt"])
        for token in tiles():
            url = f"{BUCKET}/{token}_buildings.csv.gz"
            print("streaming", url, flush=True)
            with urllib.request.urlopen(url, timeout=120) as response:
                for row in csv.DictReader(gzip.open(response, "rt")):
                    seen += 1
                    lat, lon = float(row["latitude"]), float(row["longitude"])
                    if not (LAT[0] <= lat <= LAT[1] and LON[0] <= lon <= LON[1]):
                        continue
                    if float(row["confidence"]) < CONFIDENCE or float(row["area_in_meters"]) < AREA:
                        continue
                    writer.writerow([lat, lon, row["area_in_meters"], row["confidence"], row["geometry"]])
                    kept += 1
    print(f"{out}: kept {kept} of {seen} polygons", flush=True)


if __name__ == "__main__":
    fetch(sys.argv[1])
