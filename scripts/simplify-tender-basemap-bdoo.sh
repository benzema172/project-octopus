#!/bin/bash
set -euo pipefail
# Usage: simplify-tender-basemap-bdoo.sh INPUT_DIR 02 04 08 10 14 22 30 32
cd "$1"
shift
for code in "$@"; do
 mkdir -p bdoo-simple
 prefix=bdoo/PL.PZGiK.201.$code/BDOO/PL.PZGiK.201.$code
 roads="$prefix"__OT_SKDR_L.gml
 rivers="$prefix"__OT_SWRS_L.gml
 lakes="$prefix"__OT_PTWP_A.gml
 places="$prefix"__OT_ADMS_P.gml
 if [ ! -e "$roads" ];then echo "$code unavailable";continue;fi
 for item in roads rivers lakes places; do rm -f "bdoo-simple/$code-$item.json"; done
 ogr2ogr -f GeoJSON "bdoo-simple/$code-roads.json" "$roads" -dialect SQLite -sql "SELECT kategoriaZarzadzania as category, ST_LineMerge(ST_Union(geometria)) AS geometry FROM OT_SKDR_L WHERE kategoriaZarzadzania IN ('krajowa','wojewódzka') GROUP BY kategoriaZarzadzania" -simplify 450 -t_srs EPSG:4326 -clipdst 14.2 50.8 20.2 54.7 -lco COORDINATE_PRECISION=4
 ogr2ogr -f GeoJSON "bdoo-simple/$code-rivers.json" "$rivers" -dialect SQLite -sql "SELECT nazwa as name, ST_LineMerge(ST_Union(geometria)) AS geometry FROM OT_SWRS_L WHERE nazwa IS NOT NULL AND rodzaj='rzeka' GROUP BY nazwa" -simplify 300 -t_srs EPSG:4326 -clipdst 14.2 50.8 20.2 54.7 -lco COORDINATE_PRECISION=4
 ogr2ogr -f GeoJSON "bdoo-simple/$code-lakes.json" "$lakes" -dialect SQLite -sql "SELECT nazwa as name, geometria FROM OT_PTWP_A WHERE ST_Area(geometria)>=100000 AND rodzaj NOT LIKE '%morska%'" -simplify 180 -t_srs EPSG:4326 -clipdst 14.2 50.8 20.2 54.7 -lco COORDINATE_PRECISION=4
 ogr2ogr -f GeoJSON "bdoo-simple/$code-places.json" "$places" -where "rodzaj='miasto' OR liczbaMieszkancow>=3000" -select nazwa,liczbaMieszkancow -t_srs EPSG:4326 -clipdst 14.2 50.8 20.2 54.7 -lco COORDINATE_PRECISION=4
 echo "finished $code"
done
