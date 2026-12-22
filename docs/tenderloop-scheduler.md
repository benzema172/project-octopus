# TenderLoop independent schedule

Use a dedicated production-only `TENDERLOOP_CRON_SECRET` and a matching
Vault secret. Never set the shared `CRON_SECRET` solely for TenderLoop: doing
so authorizes previously inactive Octopus workers as well.

The scheduled entry point is `POST /api/cron/tenderloop-scheduled`. It accepts
`Authorization: TenderLoop v1:<epoch seconds>:<hex HMAC-SHA256>` where the
message is `tenderloop:daily:v1:<epoch seconds>`. A signature is valid for no
more than five minutes, and only on its Warsaw calendar date. A replay during
that interval cannot rerun a claimed workspace/day. The response omits workspace
identifiers. The long-lived secret stays in Vault/Vercel, not in the pg_net queue,
cron command, URLs, source code, logs or exports.

For an existing Supabase installation with pg_cron, pg_net, Vault and pgcrypto,
configure a separate job as the database administrator (do not put the value
of the secret here). In an installation using GMT as `cron.timezone`, run at
`0 18,19 * * *` and evaluate `extract(hour from now() at time zone
'Europe/Warsaw')=20` before dispatch. Example dispatch SQL (replace the hostname
with the verified production hostname, not a user-provided address):

```sql
WITH stamp AS (
  SELECT floor(extract(epoch from now()))::bigint AS epoch
), signature AS (
  SELECT epoch, encode(extensions.hmac('tenderloop:daily:v1:' || epoch,
    decrypted_secret, 'sha256'), 'hex') AS mac
  FROM stamp CROSS JOIN vault.decrypted_secrets
  WHERE name = 'tenderloop_cron_signing_key'
)
SELECT net.http_post(
  url := 'https://YOUR_PRODUCTION_HOST/api/cron/tenderloop-scheduled',
  body := '{}'::jsonb,
  headers := jsonb_build_object('Content-Type','application/json',
    'Authorization','TenderLoop v1:' || epoch || ':' || mac),
  timeout_milliseconds := 150000)
FROM signature
WHERE extract(hour from now() at time zone 'Europe/Warsaw') = 20;
```

A privileged operator may use the same dispatch without the final time guard
for an idempotent same-day catch-up. Do not retry repeatedly: inspect the
actual `tender_scan_runs` row and HTTP result first. A run is claimed before any
external feed fetch, failed work is recorded; duplicate runs do not fetch feeds.
The separately configured Octopus cron jobs are unchanged. Keep a distinct
private job name and store no signing key in migrations or public source.
