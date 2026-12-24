# Exact BZP recovery (offline operator review)
 
The official integration documentation (https://ezamowienia.gov.pl/pl/integracja/, Appendix 3 OpenAPI) documents `NoticeNumber`, `NoticeType`, publication date from/to and page size. Request one individual number with the known publication day and exact notice type; use a User-Agent, never retry on 403 or run a wider search from this tool. Save the original JSON response unmodified. Do not fetch a case's entire attachments or use the buyer's location as the worksite.
 
Run the offline review, with the original first and up to four selected changes:
 
```sh
node scripts/tender-bzp-recovery-review.mjs '2026/BZP 00582494/01' original.json '2026/BZP 00611217/01' change.json
```
 
The command reads only local regular files (2 MB each), checks exact ID/type, official body heading, original procedure identity, publication chronology, linked amendments and before/after submission deadlines in Warsaw time. It checks the resulting deadline against the original API record's current deadline. This matters because the API can update `submittingOffersDate` on an original record while the original HTML still shows the historical date. Missing transitions or contradictory evidence fail closed. Locality review uses the production worksite classifier and public registry, never the buyer's address. The command does not download notices, run a live scan, import a case, or confirm that every amendment was selected; authenticate the download separately and review any changed non-deadline terms. The estimated locality point is not a verified street/parcel.
 
Confirmed individual official API responses, 24 December 2026:
 
- Wysoka, ZP.271.26.2026, BZP 00562767/01 (26 November), amendments 00584801/01 (8 December), 00603674/01 (17 December): 11 → 18 → 29 December, 10:00 Warsaw. Current original API deadline also 29 December 10:00. The worksite classifier does not yet disambiguate Wysoka; explicit Wysoczka cadastral district needs independent verification.
- Łekno, RI.271.18.2026.FZ, BZP 00582494/01 (7 December), amendment 00611217/01 (21 December): 22 December 09:00 → 5 January 2027 09:00 Warsaw. Current original API deadline agrees. The ordered explicit municipality/county/province/locality worksite field is now understood, matching Łekno (SIMC 0531909), approximate range 7.87 km ±5 km from the configured center.
 
Neither case is admitted automatically. Review the saved register and queue, and use an authenticated, explicitly confirmed recovery flow before any write.
 
## V65 scanner and queue deadline integrity
 
The original BZP JSON date is treated as the current provider snapshot; the original body section 8.1 is separate historical evidence. Amendments with explicit before/after fields are parsed in Warsaw time, and malformed, duplicate or API-only revision dates require review. For new regional discoveries the verified current snapshot is not replaced by a disconnected historical amendment. A matching after-value can establish the revision anchor; a connected before-value may extend **or shorten** the deadline. The same guard protects already tracked cases (using the existing atomic compare-and-set writer) and the deferred queue (database lock, durable conflict watermark). Conflicts result in partial scan coverage and retain the prior deadline rather than a guessed update. TED stays unchanged. No additional provider fetch is made by this change.

## V66 exact authenticated BZP workflow

The scanner panel allows an authorized user with write access to Przetargi to provide the original number and publication day, up to four exact amendments, and optionally the full cadastral parcel ID. The server queries only these official BZP IDs and validates the local publication day, original identity, each linked before/after date, and actual worksite. A parcel query uses the exact ID only; it must match the explicit cadastral district, number and commune in the original procurement scope. The compact PRNG municipality index maps TERC subcodes 4/5 to their verified parent type 3 for administrative qualifiers only (GUS: https://bdl.stat.gov.pl/BDL/metadane/teryt/rodzaj). Coordinates and the bounding uncertainty are computed from the verified GUGiK ULDK geometry (https://uldk.gugik.gov.pl/opis.html); no user-entered coordinates or inferred buyer location are admitted.

A durable shared exact-recovery budget allows one batch of up to five BZP records per minute, outside the protected daily scan window and while no recent scan is running. It is not a guarantee of upstream capacity: provider errors stop immediately. Preview saves no case. Explicit confirmation refetches only the selected evidence, checks the digest and saved workspace profile, checks exact existing/deferred identity, then atomically admits a new case and all supplied amendments + audit evidence. A failed operation rolls back entirely. No status or existing estimate is overwritten, no document submitted, no additional scheduled scan. Unknown/ambiguous/outside worksites and partial or conflicting deadline chains require separate review. Other non-deadline amendments may still exist.
