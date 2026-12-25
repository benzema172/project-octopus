# Public institutional directory: TenderLoop coverage reference

Official publisher: Strona Główna Biuletynu Informacji Publicznej, gov.pl.
Public download entry point: https://www.gov.pl/web/bip/spis (active subjects).
Export: https://aplikacje.gov.pl/app/bip-back/export/subjects/published
Retrieved 2026-12-25, ZIP SHA-256 09ee7b8f4a8bfd6d315cce64e362fac4fefb4e8f899073c7a70494f401017585.
Source 13,657 active XML records; 499 matched one of the 97 official PRG
commune IDs whose territory intersects the 60-km Wągrowiec circle (PRG
geometry snapshot 2026-12-23 in local-bip-catalog.json).
This is an address-based registry subset, not all contracting entities
or all worksites inside the circle. An exact parent ID in the export is
a directory relationship, not a legal determination of subordination.
A registry BIP URL is not verification of a procurement index.

The offline transformation in scripts/tenders/build-bip-unit-directory.py
retains only public institutional directory ID, institution name, office
TERC, exact directory parent ID/name when resolvable, and HTTPS public
BIP link. It excludes all email/telephone/redactor/contact and address
detail columns. The archive is not stored in the repository. No live
download is performed by the application; existing scanner cadence is
unchanged. Data attribution and transformation date are shown in the UI.
Gov.pl reuse guidance:
https://www.gov.pl/web/gov/wykorzystaj-informacje-sektora-publicznego2
