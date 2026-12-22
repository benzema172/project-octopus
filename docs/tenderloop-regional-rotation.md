# TenderLoop — opcjonalna rotacja uzupełniająca BZP (V12)

**Initially OFF for every workspace.** Existing national scan at 20:00 Europe/Warsaw is untouched. Migration `20261222230000_tenderloop_regional_rotation.sql` creates private settings, dispatch ledger and helper functions only. It does NOT create a cron job, enable a user profile, run an external request, or manufacture a tender scan record. Enable only after operator verification of the independent supplementary job below, and explicit admin opt-in.

## API and UI integration

- Read `GET /api/company/tenders?workspaceId=…&format=rotation` → `{rotation: {settings,scannerReady,effectiveEnabled,hourWarsaw,lastDispatch,nextPlanned,coverage}}`.
- Admin write `POST {workspaceId,action:"rotationSettings",rotation:{enabled:true|false,provinces:[...],windows:[...],cadence_days:1|2|3|7}}`; response `{ok:true,rotation:…}`. Explicit enabled boolean, unique documented BZP province codes max4, unique window IDs max6 (`recent`, `d15-22`, `d23-30`, `d31-40`, `d41-50`, `d51-60`), nonempty selections when enabling. Default disabled/empty/daily preference. Existing enabled scanner + `bzp` source required to enable; disabling is always allowed. Later disabling BZP or the main scanner suspends rotation automatically; the existing saved choice is retained. The settings route requires admin access and does not alter main profile, radius, sources, daily schedule or other workspace data.
- For Wągrowiec +40 km suggest PL30 Wielkopolskie + PL04 Kujawsko-Pomorskie as user-editable buyer-region coverage, **not inferred worksites**. No auto-enable or geographic qualification. A buyer can be in another province from the actual worksite.
- `lastDispatch` is the latest **dispatch reservation**, includes `dispatch_day`, `province`, `window_id`, `run_key`, `created_at`, `scan_status`, `scan_started`, `scan_finished`. If status is null the actual scan is unconfirmed; never label a reservation as a successful fetch. `coverage[]` lists selected scopes with latest actual run status/dates and publication bounds (legacy runs may not record bounds), and `last_ok_finished_at`, `last_ok_from`, `last_ok_to` for most recent successful run. `partial`, `error`, `running` are not completion. No prior row is a known zero-scan scope, not zero tenders.
- `nextPlanned` is earliest eligible **forecast**, subject to installed operator schedule, scope availability, shared cooldown, and other workspaces competing for a single global dispatch/day. `day`, `province`, `window`, `runKey`; null if disabled/not ready/no scope. Show planned time 12:00–12:59 Warsaw and label forecast rather than guarantee. Config enabled alone does not prove a cron job is installed. Disabling prevents future claims, but cannot undo a request already reserved/dispatched.
- Cadence is minimum whole Warsaw calendar days between dispatch reservations per workspace, not number of completed source scans. The oldest attempted eligible workspace is selected globally (never attempted first, then UUID), and its least recently attempted scope (never attempted first, then profile order) is chosen. A failed request does not loop/retry; scope gets revisited on a subsequent rotation. Manual same-day scope already present is skipped. Up to 24 province×window combinations per workspace at minimum one per day; a complete cycle may take much longer when multiple workspaces compete. Rolling publication slices move over time; intermittent scans **do not guarantee full 60-day coverage**, and no implication of scanning all procurement platforms or open bids is made. Read actual bounds in coverage and validate official tender card.

## Operator installation (not executed automatically)

Only after verifying the existing `TENDERLOOP_CRON_SECRET` Vercel configuration, corresponding existing Vault secret `tenderloop_cron_signing_key`, deployed v2 signed regional route, and explicit authorisation of supplemental schedule, create ONE new pg_cron job with distinct name. Keep the existing daily job unchanged. Assuming `cron.timezone=GMT`, schedule `0 10,11 * * *` (noon Warsaw CET/CEST) with SQL below. No new secret, no changes to `CRON_SECRET`, no printed secret/signature. Use the actual verified production hostname, not arbitrary supplied URL. The function independently applies 12:00–12:59 local gate. The PL/pgSQL block checks Vault before reserving; the reservation and pg_net enqueue run in the same DB transaction. A transport/HTTP failure after commit remains an unconfirmed dispatch. No automatic retry or same-day second reservation.

```sql
DO $rotation$
DECLARE
  signing_key text;
  plan jsonb;
  epoch bigint;
  mac text;
BEGIN
  SELECT decrypted_secret INTO STRICT signing_key FROM vault.decrypted_secrets
  WHERE name='tenderloop_cron_signing_key';
  IF signing_key IS NULL OR length(signing_key)=0 THEN RETURN; END IF;
  plan := public.claim_tender_rotation_dispatch();
  IF plan IS NULL THEN RETURN; END IF;
  epoch := floor(extract(epoch from clock_timestamp()))::bigint;
  mac := encode(extensions.hmac('tenderloop:regional:v2:' || (plan->>'workspaceId') || ':' || (plan->>'province') || ':' || (plan->>'window') || ':' || epoch, signing_key,'sha256'),'hex');
  PERFORM net.http_post(
    url := 'https://VERIFIED_PRODUCTION_HOST/api/cron/tenderloop-regional?workspaceId=' || (plan->>'workspaceId') || '&province=' || (plan->>'province') || '&window=' || (plan->>'window'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','Authorization','TenderLoop v2:' || epoch || ':' || mac),
    timeout_milliseconds := 150000);
END;
$rotation$;
```

Check real matching `tender_scan_runs` and HTTP result; never insert a scan row to simulate a successful reservation. A duplicate/partial/207/timeout can mean no fetch, a partial result or an incomplete check. If slot is missed due to cooldown, wait for the next eligible day; do not install retry loops. A disable stops subsequent automatic plans; a queued request may still start. Existing endpoint revalidates signature and normal regional claim, including two-minute cooldown and daily slot.

## Limits and safety

Global automatic ledger primary key on Warsaw day and advisory transaction lock ensure at most one automatic reservation per day across all workspaces. Selection also backs off if *any* workspace has a genuine scan claim in preceding 2 min, or a running claim in preceding 3 min. The chosen workspace's existing regional advisory lock and a recheck guard the short reservation transaction. Network work occurs later in existing signed route (which claims its own real run). Manual/repair/other provider traffic not reserved by this global rotation can still overlap; anonymised dispatch day reservation survives workspace deletion; primary provider/IP limit is not guaranteed against unrelated traffic. Do not separately trigger regional jobs together. Each existing regional invocation still uses bounded 14 ordinary BZP queries +2 retries; see regional docs. No new external provider, no automatic dispatch from UI, no update to legacy daily behavior, no RLS bypass reserved for users. RPCs are security-invoker/service-role-only, public/anon/authenticated revoked. Status route scopes coverage and dispatch to authenticated workspace; only boolean effects of shared global daily cap are visible through forecast.

Local PGlite verifies OFF, BZP readiness, candidate fairness/cadence, global day uniqueness, cooldown, same-scope manual dedup, real run status vs dispatch reservation, manual coverage, role denial. True clock guard tested; concurrency via PGlite single connection does not substitute for production multi-session stress. Existing regional-claim/signed route tests maintained. Operator SQL shown here is a deployment procedure, not a production action taken by this patch.
