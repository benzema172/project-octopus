-- Read-only view of bounded discovery overflow; not a tender case and not a map point.
create function public.read_tender_deferred_review(p_workspace uuid,p_filter text,p_page integer)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 with scoped as materialized (
  select d.source,d.external_id,d.offer_deadline,d.first_seen_at,d.next_at,d.attempts,d.revision_conflict,
    left(d.notice->>'title',350) title,left(d.notice->>'work_location',250) work_location,
    left(d.notice->>'location_review_reason',600) reason,
    case when d.source='bzp' and d.notice->>'source_url' ~ '^https://ezamowienia\.gov\.pl/mo-client-board/bzp/notice-details/id/[a-f0-9-]{36}$' then d.notice->>'source_url'
      when d.source='ted' and d.notice->>'source_url'='https://ted.europa.eu/pl/notice/-/detail/'||d.external_id then d.notice->>'source_url' else null end source_url,
    case when d.offer_deadline<=now() then 'expired' when d.revision_conflict or d.attempts>=6 then 'manual' when d.next_at<=now() then 'due' else 'waiting' end state
   from public.tender_deferred_discovery d where d.workspace_id=p_workspace
 ), sel as materialized (select * from scoped where p_filter='all' or state=p_filter), page as (
  select * from sel order by first_seen_at,source,external_id offset (greatest(0,least(p_page,15))*25) limit 25
 ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) order by first_seen_at,source,external_id) from page),'[]'::jsonb),
 'total',(select count(*) from sel),'workspaceTotal',(select count(*) from scoped),
 'counts',(select jsonb_build_object('due',count(*) filter(where state='due'),'waiting',count(*) filter(where state='waiting'),'manual',count(*) filter(where state='manual'),'expired',count(*) filter(where state='expired')) from scoped),
 'page',greatest(0,least(p_page,15)),'pageSize',25,'checkedAt',now())
$$;
revoke all on function public.read_tender_deferred_review(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.read_tender_deferred_review(uuid,text,integer) to service_role;
