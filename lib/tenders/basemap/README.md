# TenderLoop offline basemap — GUGiK 2026

This bundled, generalized preview is derived from public Polish government vector datasets. It is not a street map, address database, cadastral survey, or navigation product.

## Source and reuse

- **GUGiK, Państwowy Rejestr Granic (PRG), 2026**. [Official data description](https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/), [2026 release](https://www.gov.pl/web/gugik/aktualizacja-danych-prg-na-1-stycznia-2026-r). Free for ordinary public reuse. Downloaded through GUGiK's official WFS on **22 December 2026**. Full 16-province layer (A01_Granice_wojewodztw) and regional county layer (A02_Granice_powiatow, 181 matched features). WFS GetFeature result timestamp: 2026-12-22.
- **GUGiK, Baza Danych Obiektów Ogólnogeograficznych (BDOO), 2026**. [Official data description and unrestricted reuse terms](https://www.geoportal.gov.pl/pl/dane/baza-danych-obiektow-ogolnogeograficznych-bdoo/). [Official 2026 update](https://www.geoportal.gov.pl/aktualnosci/nowa-baza-danych-obiektow-ogolnogeograficznych-bdoo-2/), derived from BDOT10k updated in 2025. Downloaded through the official [BDOO download service](https://mapy.geoportal.gov.pl/wss/service/PZGIK/BDOO/WMS/PobieranieBDOO) on 22 December 2026. Regional packages for voivodeship codes 02, 04, 08, 10, 14, 22, 30, 32: https://opendata.geoportal.gov.pl/bdoo/2026/PL.PZGiK.201.<code>.zip. GUGiK BDOO is available free and for any use. [GUGiK explanation of unrestricted PRG/BDOO data reuse](https://opendata.geoportal.gov.pl/PublikacjeGUGiK/2021/GUGiK_2021_Praktyczne_Aspekty_Infrastryktury_Danych_Przestrzenych_w_Polsce_cz2_6MB.pdf).

The packaged coordinates retain the real source geometry, simplified for readability and size. No street, parcel, or address precision is claimed. Road and water detail is limited to the regional bounding box and the eight named provinces, which cover the Wągrowiec 150 km circle. Other Polish provinces still have their boundaries. Native OSM tiles remain optional and retain their own attribution when visible. The offline source contains no OSM tiles, geocoded user information or remote requests.

## Regeneration

Use GDAL/OGR 3.10+ and Python 3. Run in a temporary directory, not in application source. PRG WFS requests:

```sh
base='https://mapy.geoportal.gov.pl/wss/service/PZGIK/PRG/WFS/AdministrativeBoundaries'
curl -L "$base?service=WFS&version=2.0.0&request=GetFeature&typeNames=ms:A01_Granice_wojewodztw" -o woj.gml
curl -L "$base?service=WFS&version=2.0.0&request=GetFeature&typeNames=ms:A02_Granice_powiatow&bbox=51.0,14.4,54.6,20.0,urn:ogc:def:crs:EPSG::4326" -o powiat.gml
ogr2ogr -f GeoJSON woj-simple.json woj.gml -simplify 650 -t_srs EPSG:4326 -lco COORDINATE_PRECISION=4
ogr2ogr -f GeoJSON powiat-simple.json powiat.gml -simplify 500 -t_srs EPSG:4326 -lco COORDINATE_PRECISION=4
for code in 02 04 08 10 14 22 30 32; do
  curl -L "https://opendata.geoportal.gov.pl/bdoo/2026/PL.PZGiK.201.$code.zip" -o "bdoo-$code.zip"
  unzip -oq "bdoo-$code.zip" '*OT_SKDR_L.gml' '*OT_SWRS_L.gml' '*OT_PTWP_A.gml' '*OT_ADMS_P.gml' -d bdoo
done
# From repository root:
scripts/simplify-tender-basemap-bdoo.sh "$temporary_directory" 02 04 08 10 14 22 30 32
python scripts/pack-tender-basemap.py "$temporary_directory"
```

BDOO selects national and voivodeship roads (not minor streets), named rivers, water polygons of at least 0.1 km², and city/town points. Simplification: roads 450 m, rivers 300 m, lakes 180 m, then projection to WGS84 and box clipping. County boundaries 500 m, provinces 650 m. Geometry is packed as integer-scaled WGS84 longitude/latitude pairs (×10,000). The bundled JSON shards (each under 85 kB) are imported as static application source modules, so fallback rendering makes zero external map-data requests.

## Named county polygons and circle intersection

The coloured county layer uses the same official PRG **A02_Granice_powiatow** WFS query above, downloaded **23 December 2026** (181 actual polygon features, 25,502,927 source bytes), not approximate circles around county seats. It retains official TERC `JPT_KOD_JE` and `JPT_NAZWA_` (city counties are displayed as such), polygon holes/multipolygons, and all territorial parts. Generate using GDAL in source metric CRS then convert to WGS84:

```sh
ogr2ogr -f GeoJSON counties.json powiat.gml -select JPT_KOD_JE,JPT_NAZWA_,JPT_NAZWA1,JPT_WAZNA_,JPT_SJR_KO -makevalid -simplify 100 -t_srs EPSG:4326 -lco COORDINATE_PRECISION=5
python scripts/pack-tender-counties.py counties.json
```

The delta-packed layer contains 181 named counties; rings are rounded to 5 decimals and generalized by 100 m. Radius membership is distance from the profile centre to actual generalized polygon geometry (including holes), with great-circle segment distances; browser rendering makes no new network requests. At Wągrowiec 52.808,17.199 and 60 km there are 21 county areas, including the small portion of powiat wałecki. This agrees with independent unsimplified-source EPSG:2180 GDAL distance verification. The nearest excluded county is międzychodzki (~61.76 km in source projection). County fill is visual only, does not alter tender worksite coordinates, map filters or automatic admission, and may extend beyond the drawn circle. No boundary detail is invented outside the bundled regional coverage.
