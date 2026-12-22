-- One immutable price benchmark per case. Later market observations are append-only
-- via the tenant-scoped service API and do not rewrite the frozen comparator.
create unique index tender_events_hypothetical_price_once
  on public.tender_events(workspace_id,tender_id) where kind='hypothetical_price_frozen';
create index tender_events_market_history
  on public.tender_events(workspace_id,tender_id,kind,created_at desc,id desc)
  where kind in ('hypothetical_price_frozen','market_opening_logged','market_award_logged');
