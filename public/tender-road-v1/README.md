# Wągrowiec road estimate index · ODbL 1.0

The road data and all `points-*.json` plus the `manifest.json` of this folder form an independent derived database licensed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). **© OpenStreetMap contributors** ([copyright and licence](https://www.openstreetmap.org/copyright)); regional extracts provided by [Geofabrik](https://download.geofabrik.de/europe/poland.html). No procurement data, user coordinates, credentials, or personal account information are included. The separate Octopus application code is not part of this database. The complete released lookup database is directly downloadable from this folder, via the manifest's named shards and checksums, without authentication.

## Exact inputs and reproducibility

Three archived public PBFs dated 1 December 2026; actual embedded data timestamps and SHA-256 are in `manifest.json`. No live OSM service, tiles, or routing API is called. Public extracts omit contributor account metadata.

- https://download.geofabrik.de/europe/poland/wielkopolskie/wielkopolskie-261201.osm.pbf
- https://download.geofabrik.de/europe/poland/kujawsko-pomorskie/kujawsko-pomorskie-261201.osm.pbf
- https://download.geofabrik.de/europe/poland/zachodniopomorskie/zachodniopomorskie-261201.osm.pbf

The full alteration method is included in `scripts/build-tender-road-index.py` in the same repository; run with Python 3 and pyosmium, passing the downloaded files in the order above. To reproduce, name them `wielkopolskie.osm.pbf`, `kujawsko-pomorskie.osm.pbf`, `zachodniopomorskie.osm.pbf`, verify SHA-256 against manifest, then execute:

```sh
python scripts/build-tender-road-index.py public/tender-road-v1 wielkopolskie.osm.pbf kujawsko-pomorskie.osm.pbf zachodniopomorskie.osm.pbf
```

The temporary graph is not included in the live application; the exact public alteration algorithm, input versions and result database are provided. Rows contain latitude × 100000, longitude × 100000, metres and seconds along a real directed road path from the origin's snapped node, and the OSM node ID. These are precomputed fastest-model routes from one fixed public origin (52.808,17.199), not arbitrary point-to-point routing. Distances are summed along original consecutive vertices, with no synthetic crossings. Only shared OSM node IDs connect ways. Passenger-car paved/main-road model; specified one-way directions and common via-node restrictions apply; unsupported conditional/via-way restrictions omitted conservatively, restricted and ambiguous access, barriers and fords omitted. The graph is clipped to 85 km and three regions, with 61 km destination sampling. Omitted roads and boundary paths may make the result incomplete. Numeric speed tags and conservative per-class speeds are used, not measured traffic, legally binding driving speeds or guaranteed shortest road distances. Some directional or physical restrictions may be missing from the source; not a navigation product or heavy vehicle routing. Origin and destination snap gaps are reported separately and never added as imagined road length. The 300 m destination snap rejects distant/unsampled road nodes; not all routes are represented. Location accuracy in TenderLoop is independent of snapping and may be several kilometres for a municipality-centre point.

Sampling uses a fixed geographic grid, choosing the reachable eligible road node closest to each cell centre. No new geometry is fabricated. All source-derived points and route distances are publicly shared here under ODbL; the actual published index is complete for this version, though not a complete street network.
