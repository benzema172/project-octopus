-- Operator runbook, NOT an automatic migration. Execute only once the deployed
-- dedicated signed endpoint and current official CSV terms are verified.
-- Replace the placeholder below with the verified production hostname, not a
-- request-provided URL. No secret values in job command/source/logs.
-- Re-running as the same cron owner is idempotent for this distinct job name.
do $install$
declare
  production_host constant text := 'VERIFIED_PRODUCTION_HOST';
  job_name constant text := 'tenderloop-open-nexus-hourly';
  job_id bigint;
  command text;
begin
  if production_host='VERIFIED_PRODUCTION_HOST' or production_host !~ '^[a-zA-Z0-9][a-zA-Z0-9.-]+$' then
    raise exception 'Set verified production hostname before installing';
  end if;
  if to_regclass('cron.job') is null or to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Required managed cron/Vault extensions unavailable';
  end if;
  if coalesce(current_setting('cron.timezone',true),'GMT') not in ('GMT','UTC','Etc/UTC') then
    raise exception 'Verify scheduler timezone first; no timezone changes performed';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(job_name,0));
  if exists(select 1 from cron.job j where j.jobname is distinct from job_name and j.command like '%/api/cron/tenderloop-open-nexus%') then
    raise exception 'Another named job already dispatches this route; inspect manually';
  end if;
  if exists(select 1 from cron.job j where j.jobname=job_name and (j.username<>current_user or j.database<>current_database())) then
    raise exception 'Job belongs to a different owner or database; inspect manually';
  end if;
  if (select count(*) from cron.job j where j.jobname=job_name)>1 then
    raise exception 'Ambiguous duplicate jobs; inspect manually';
  end if;
  command:=format($command$
DO $dispatch$
DECLARE signing_key text; epoch bigint; mac text;
BEGIN
  -- Always bounded maintenance; no provider request when no opted-in company.
  PERFORM public.prune_tender_open_nexus_expired(24);
  IF NOT public.claim_tender_open_nexus_dispatch() THEN RETURN; END IF;
  SELECT decrypted_secret INTO STRICT signing_key FROM vault.decrypted_secrets
    WHERE name='tenderloop_cron_signing_key';
  IF signing_key IS NULL OR length(signing_key)=0 THEN
    RAISE EXCEPTION 'Missing dedicated signing key'; -- rollback claim, no request
  END IF;
  epoch:=floor(extract(epoch from clock_timestamp()))::bigint;
  mac:=encode(extensions.hmac('tenderloop:open-nexus:v1:' || epoch,signing_key,'sha256'),'hex');
  PERFORM net.http_post(
    url := %L,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','Authorization','TenderLoop v1:' || epoch || ':' || mac),
    timeout_milliseconds := 60000);
END;
$dispatch$;
$command$,'https://'||production_host||'/api/cron/tenderloop-open-nexus');
  -- Only this named job. Never alter global cron secrets or jobs.
  select j.jobid into job_id from cron.job j where j.jobname=job_name and j.username=current_user;
  if job_id is null then
    perform cron.schedule(job_name,'5 * * * *',command);
  else
    perform cron.alter_job(job_id,schedule:='5 * * * *',command:=command,active:=true);
  end if;
end
$install$;
