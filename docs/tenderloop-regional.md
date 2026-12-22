# TenderLoop — regional history scan (up to 60 days)

The standard BZP/TED scanner still fetches the last 36 hours nationally. The original regional BZP option still fetches the latest rolling 14 × 24 hours. Historical regional scans are **additional, explicitly selected publication slices**, not a comprehensive backfill of all providers or all open deadlines. The provider filter `OrganizationProvince` concerns the buyer; it never confirms the place of construction. Worksite verification and uncertain-location routing stay independent.

## Available windows

| Window ID | UI label | Approximate publication age |
|---|---|---|
| `recent` | Ostatnie 14 dni | 0–14 d, unchanged rolling window |
| `d15-22` | 15–22 dni temu (z nakładką) | first historical slice, overlaps recent by up to one Warsaw day |
| `d23-30` | 23–30 dni temu | next historical slice |
| `d31-40` | 31–40 dni temu | first older slice |
| `d41-50` | 41–50 dni temu | next older slice |
| `d51-60` | 51–60 dni temu | oldest supported slice |

Older slices anchor to the start of the selected Warsaw day; adjacent boundaries do not shift when the user runs them minutes apart. The first historical slice deliberately overlaps the recent window, including a 25-hour DST day. Actual UTC `publicationFrom` and `publicationTo` are recorded in new scan summaries and the regional source-added audit. The overlap is safe because source IDs and revision keys are deduplicated. A new historical case requires a real future deadline: either the original official deadline or the latest unambiguous linked amendment found in the selected slice. Unknown/expired deadlines are excluded; earlier amendments do not regress a newly verified deadline. Changes published outside a slice may not be seen in that scan, and an extension alone may stay in `unmatchedUpdates` if the original was not yet registered. Check the latest official tender card before decisions. The API's 250-case index cap is a separate limitation; changing the UI filter does not fetch beyond it.

Each invocation covers one province and one bounded interval, uses at most 4 works pages + 4 services pages + 6 updates pages (100 notices/page), with two shared transient retries. It does not scan all these windows in one call. Partial pages/errors remain reported, no bulk retry loop. See the [official BZP rate-control notice](https://ezamowienia.gov.pl/pl/mechanizm-kontroli-ruchu-dla-endpointow-w-ramach-api-bzp/) (30/minute per IP) and [page-size notice](https://ezamowienia.gov.pl/pl/planowane-zmiany-w-api-bzp/). Cross-workspace/IP concurrency and another service sharing the upstream IP still need a separate global rate limiter; the per-workspace claim does not guarantee their combined budget. Do not schedule simultaneous backfills or repeatedly trigger after HTTP 403/429.

## API, idempotency, and operation

1. Apply `20261222214500_tenderloop_regional_claim.sql` before deploying the matching application. It adds a service-role-only security-invoker RPC and a short transaction advisory lock for scan inserts, without changing RLS or modifying a user's existing data. The claim checks previous scope first (legacy recent key is kept), then all scan rows in the workspace over the last two minutes, then inserts only a real running claim. The 19:58–20:59 Warsaw daily provider slot is reserved. The lock only serializes the small claim transaction; it is not held throughout network fetching. Regular daily/manual/repair keys and normal insertion logic remain unchanged. A manual/repair or signed catch-up launched after a successful regional claim can still start; do not intentionally overlap them.
2. A write-authorized user can choose the slice in `Skaner i ustawienia` or POST `{action:"regionalScan", workspaceId, province:"PL30", window:"d31-40"}`. Omitted `window` retains the previous 14-day scope.
3. For an authorized operator, use the existing independent TenderLoop secret. Legacy signed calls without a `window` use `Authorization: TenderLoop v1:<epoch>:<mac>` with message `tenderloop:regional:v1:<workspace>:<province>:<epoch>`. Explicit `window` (even `recent`) uses `Authorization: TenderLoop v2:<epoch>:<mac>` with message `tenderloop:regional:v2:<workspace>:<province>:<window>:<epoch>`. The URL must pass the same workspace, province and window; no cross-scope replay is allowed. Existing five-minute and same-Warsaw-day signature constraints still apply. The actual run key for recent remains `regional:<province>:<Warsaw-date>`, and older is `regional:<province>:<window>:<Warsaw-date>`. Consequently explicit recent cannot duplicate the legacy scan of the same selected day.

Example one-shot dispatch using the existing Vault secret, following the [scheduler instructions](tenderloop-scheduler.md). Replace placeholders with the verified workspace/host; never print the secret or digest:

```sql
WITH stamp AS (
  SELECT floor(extract(epoch from now()))::bigint AS epoch,
    'WORKSPACE_UUID'::text AS workspace_id,
    'PL30'::text AS province,
    'd15-22'::text AS window_id
), signature AS (
  SELECT epoch, workspace_id, province, window_id,
    encode(extensions.hmac('tenderloop:regional:v2:' || workspace_id || ':' || province || ':' || window_id || ':' || epoch,
      decrypted_secret,'sha256'),'hex') AS mac
  FROM stamp CROSS JOIN vault.decrypted_secrets
  WHERE name='tenderloop_cron_signing_key'
)
SELECT net.http_post(
    url := 'https://VERIFIED_PRODUCTION_HOST/api/cron/tenderloop-regional?workspaceId=' || workspace_id || '&province=' || province || '&window=' || window_id,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','Authorization','TenderLoop v2:' || epoch || ':' || mac),
    timeout_milliseconds := 150000)
FROM signature;
```

Wait at least 2 minutes between actual claims. Check the returned HTTP status plus the matching `tender_scan_runs` row (`run_key`, `status`, `summary`); only a claimed run can read feeds. A 207 or skipped response is not proof of a completed scan; inspect the database row and existing claim before any later action. Never manually fabricate a scan history record. Do not install an additional permanent cron schedule as part of this migration.
