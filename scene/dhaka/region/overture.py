# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb==1.4.2"]
# ///
"""fetch overture maps buildings around the dhaka district.

usage: uv run scene/dhaka/region/overture.py CACHE

queries the public overture release on s3 by bounding box (no account or key)
and writes CACHE/overture-buildings.csv: id, wkt, height, num_floors, class
and the dataset of its first source. overture buildings are odbl 1.0 (osm and
the ml footprints it conflates). only the polygons collect.py adds, where
neither osm nor open buildings has a footprint, reach the survey.
"""

import sys
from pathlib import Path

import duckdb

RELEASE = "2026-11-18.0"
# the district's collection extent (collect.py EXTENT), padded, in degrees.
LAT = (23.7806 - 1950 / 111100 - 0.002, 23.7806 + 3300 / 111100 + 0.002)
LON = (90.4168 - 2150 / 101900 - 0.002, 90.4168 + 2350 / 101900 + 0.002)


def fetch(cache):
    out = Path(cache) / "overture-buildings.csv"
    db = duckdb.connect()
    for ext in ("httpfs", "spatial"):
        db.install_extension(ext)
        db.load_extension(ext)
    db.execute("SET s3_region='us-west-2'")
    db.execute(
        f"""
        COPY (
          SELECT id, ST_AsText(geometry) AS wkt, height, num_floors, class,
                 sources[1].dataset AS dataset
          FROM read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=buildings/type=building/*',
                            hive_partitioning = 1)
          WHERE bbox.xmin BETWEEN {LON[0]} AND {LON[1]}
            AND bbox.ymin BETWEEN {LAT[0]} AND {LAT[1]}
          ORDER BY id
        ) TO '{out}' (HEADER, DELIMITER ',')
        """
    )
    rows = db.execute(f"SELECT dataset, count(*) FROM read_csv('{out}') GROUP BY 1 ORDER BY 2 DESC").fetchall()
    print(out, rows, flush=True)


if __name__ == "__main__":
    fetch(sys.argv[1])
