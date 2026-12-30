-- Exact current BZP amendment number and bounded punctuation-sensitive document references.
create or replace function public.tender_intent_reason(p_workspace uuid,p_case uuid,p_as_of timestamptz,p_query text,p_title text,p_reference text,p_buyer text,p_location text)
returns text language plpgsql stable security invoker set search_path=pg_catalog as $$
declare q text:=public.tender_intent_normalize(p_query); pattern text; doc record; site record; normalized text;
begin
 if p_query='' then return ''; end if;
 -- Publication numbers are source identifiers, not procedure references.
 -- Match the complete identifier only, with the same case/workspace/snapshot
 -- constraints as the caller.
 if (upper(p_query) ~ '^[0-9]{4}/BZP [0-9]{8}/[0-9]{2}$' or p_query ~ '^[0-9]{1,8}-[0-9]{4}$')
    and exists(select 1 from public.tender_cases c
     where c.id=p_case and c.workspace_id=p_workspace and c.created_at<=p_as_of
       and c.source=case when upper(p_query) ~ '^[0-9]{4}/BZP ' then 'bzp' else 'ted' end
       and c.external_id=upper(p_query))
 then return 'Dokładny numer ogłoszenia źródłowego'; end if;

 -- BZP PDFs print the number without /01, with version separately.
 -- Resolve only the exact original-number alias, never fragments or a
 -- different version, and keep source, case, workspace and snapshot guards.
 if upper(p_query) ~ '^[0-9]{4}/BZP [0-9]{8}$'
    and exists(select 1 from public.tender_cases c
     where c.id=p_case and c.workspace_id=p_workspace and c.created_at<=p_as_of
       and c.source='bzp' and c.external_id=upper(p_query)||'/01')
 then return 'Dokładny numer BZP z ogłoszenia (bez wersji)'; end if;

 -- The currently linked amendment is a distinct source publication. Do not
 -- infer an identifier from free text or expose a future revision at a snapshot.
 if upper(p_query) ~ '^[0-9]{4}/BZP [0-9]{8}(/[0-9]{2})?$'
    and exists(select 1 from public.tender_cases c
     where c.id=p_case and c.workspace_id=p_workspace and c.created_at<=p_as_of
       and c.source='bzp' and c.source_revision_published_at<=p_as_of
       and c.revision_key=case when upper(p_query) ~ '/[0-9]{2}$' then upper(p_query) else upper(p_query)||'/01' end)
 then return 'Dokładny numer zapisanej aktualizacji BZP'; end if;

 if strpos(lower(concat_ws(' ',p_title,p_reference,p_buyer,p_location)),lower(p_query))>0 then return 'Dopasowanie dosłowne w danych ogłoszenia'; end if;
 if length(q)<3 or length(p_query)>100 then return null; end if;
 -- Worksite labels may contain an exact street/facility not in the parent
 -- location summary. Only match the recorded point label, never unresolved
 -- hints, registry/source text, a synthetic centroid, or multiple labels
 -- concatenated as if they were one physical site.
 for site in
  select item.value->>'label' as label
  from public.tender_cases c
  cross join lateral jsonb_array_elements(c.worksite_set->'points') with ordinality item(value,position)
  where c.id=p_case and c.workspace_id=p_workspace and c.created_at<=p_as_of
   and c.worksite_set is not null
  order by item.position limit 16
 loop
  if (p_query ~ '^[A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż ]+$' and
       strpos(' '||public.tender_intent_normalize(site.label)||' ',' '||q||' ')>0)
     or (p_query ~ '[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż ]' and
       strpos(' '||lower(site.label)||' ',' '||lower(p_query)||' ')>0)
  then return 'Dopasowanie w zapisanym miejscu robót: '||left(site.label,120); end if;
 end loop;

 -- Preserve punctuation-sensitive identifiers: normalized search only for words.
 -- A multi-part identifier may be present only in a saved, current
 -- document excerpt. Search exact identifier tokens, not punctuation-stripped
 -- fragments; label the evidence as a document match, not an official reference.
 if p_query ~ '^[A-Za-z0-9]+([./-][A-Za-z0-9]+){2,}$'
    and p_query ~ '[0-9]' and length(p_query)>=8 then
  for doc in select d.title,d.content_excerpt from public.tender_documents d
   where d.workspace_id=p_workspace and d.tender_id=p_case and d.created_at<=p_as_of and d.content_excerpt is not null
    and not exists(select 1 from public.tender_documents newer where newer.workspace_id=p_workspace and newer.tender_id=p_case and newer.title=d.title and newer.created_at<=p_as_of and (newer.version,newer.created_at,newer.id)>(d.version,d.created_at,d.id))
   order by d.created_at desc,d.id desc limit 40
  loop
   if exists(select 1 from regexp_split_to_table(lower(left(doc.content_excerpt,20000)), '[^a-z0-9./-]+') as token(value) where rtrim(token.value,'.')=lower(p_query))
   then return 'Dokładny identyfikator w zapisanym wyciągu: '||left(doc.title,120); end if;
  end loop;
 end if;
 if p_query ~ '[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż ]' then return null; end if;
 if strpos(' '||public.tender_intent_normalize(concat_ws(' ',p_title,p_reference,p_buyer,p_location))||' ',' '||q||' ')>0 then return 'Dopasowanie bez polskich znaków w danych ogłoszenia'; end if;
 -- Explicit closed vocabulary. A compound query is never relaxed into OR.
 pattern:=case
 when q in ('wodociag','wodociagi','siec wodociagowa','przylacza wodne') then '(wodociag[a-z]*|siec[a-z]* wodn[a-z]*|przylacz[a-z]* wod[a-z]*)'
 when q in ('kanalizacja','kanalizacja sanitarna','siec kanalizacyjna','sanitarna') then '(kanalizacj[a-z]* (sanitar[a-z]*|sciek[a-z]*)|siec[a-z]* kanalizac[a-z]*|kolektor[a-z]* sanitarn[a-z]*|odprowadz[a-z]* sciek[a-z]*)'
 when q in ('wentylacja','hvac','klimatyzacja') then '(wentylacj[a-z]*|klimatyzacj[a-z]*|rekuperacj[a-z]*|centr[a-z]* wentylac[a-z]*)'
 when q in ('elektryka','instalacje elektryczne','elektroenergetyka') then '(instalacj[a-z]* elektryczn[a-z]*|elektroenergetyczn[a-z]*|rozdzielni[a-z]* elektryczn[a-z]*)'
 when q in ('roboty ziemne','wykopy','wykop','odwodnienie wykopow') then '(robot[a-z]* ziemn[a-z]*|wykop[a-z]*|odwodni[a-z]* wykop[a-z]*|iglofiltr[a-z]*)'
 when q in ('cieplownictwo','ogrzewanie','instalacje grzewcze') then '(ogrzew[a-z]*|cieplown[a-z]*|instalacj[a-z]* grzewcz[a-z]*|wezel[a-z]* ciepln[a-z]*|pompa[a-z]* ciepl[a-z]*|pomp[a-z]* ciepl[a-z]*)'
 when q in ('swiatlowod','swiatlowody','telekomunikacja') then '(swiatlowod[a-z]*|telekomunikacyjn[a-z]*|kanalizacj[a-z]* kablow[a-z]*)'
 when q in ('roboty drogowe','bruk','brukarstwo','kostka brukowa') then '(robot[a-z]* drogow[a-z]*|nawierzchni[a-z]* jezdn[a-z]*|kostk[a-z]* brukow[a-z]*|brukarsk[a-z]*)'
 else null end;
 if pattern is not null and public.tender_intent_normalize(p_title) ~ ('(^| )'||pattern||'( |$)') then return 'Powiązane słownictwo branżowe w tytule'; end if;
 -- Only saved excerpts in the authenticated case/workspace; latest version by
 -- exact title at snapshot, no tender notes, no assumption of actual scope.
 for doc in select d.title,d.content_excerpt from public.tender_documents d
  where d.workspace_id=p_workspace and d.tender_id=p_case and d.created_at<=p_as_of and d.content_excerpt is not null
   and not exists(select 1 from public.tender_documents newer where newer.workspace_id=p_workspace and newer.tender_id=p_case and newer.title=d.title and newer.created_at<=p_as_of and (newer.version,newer.created_at,newer.id)>(d.version,d.created_at,d.id))
  order by d.created_at desc,d.id desc limit 40
 loop
  normalized:=public.tender_intent_normalize(left(doc.content_excerpt,20000));
  if strpos(' '||normalized||' ',' '||q||' ')>0 then return 'Fraza w zapisanym wyciągu: '||left(doc.title,120); end if;
  if pattern is not null and normalized ~ ('(^| )'||pattern||'( |$)') then return 'Powiązane słownictwo w zapisanym wyciągu: '||left(doc.title,120); end if;
 end loop;
 return null;
end;
$$;
revoke all on function public.tender_intent_reason(uuid,uuid,timestamptz,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tender_intent_reason(uuid,uuid,timestamptz,text,text,text,text,text) to service_role;
