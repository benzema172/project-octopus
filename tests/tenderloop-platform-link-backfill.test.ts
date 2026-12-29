import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {enrichStoredSourceLinks,canonicalPlatformCandidates} from '../lib/tenders/source-link-enrichment';
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
const n=(i:number)=>({source:'bzp',external_id:'2026/BZP '+String(i).padStart(8,'0')+'/01',title:'Budowa '+i,buyer:'Gmina '+i,source_url:'https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/10000000-0000-4000-8000-'+String(i).padStart(12,'0'),reference:'ocds-148610-20000000-0000-4000-8000-'+String(i).padStart(12,'0'),published_at:'2026-12-10T10:00:00.000Z',procedure_url:'https://ezamowienia.gov.pl/mp-client/search/list/ocds-148610-20000000-0000-4000-8000-'+String(i).padStart(12,'0'),official_platform_procedure_url:'https://platformazakupowa.pl/transakcja/'+(1000+i)});
test('only exact original qualified candidates, conflicting links and missing evidence never become repairs',()=>{
 expect(canonicalPlatformCandidates([n(1),n(1)])).toHaveLength(1);
 expect(canonicalPlatformCandidates([n(1),{...n(1),official_platform_procedure_url:undefined}])).toEqual([]);
 expect(canonicalPlatformCandidates([n(1),{...n(1),official_platform_procedure_url:n(2).official_platform_procedure_url}])).toEqual([]);
 expect(canonicalPlatformCandidates([n(1),{...n(2),official_platform_procedure_url:n(1).official_platform_procedure_url}])).toEqual([]);
 expect(canonicalPlatformCandidates([n(1),{...n(1),source_url:'https://example.test'}])).toEqual([]);
 expect(canonicalPlatformCandidates([n(1),{...n(1),external_id:'2026/BZP 00000008/01',is_update:true,prior_external_id:n(1).external_id}])).toEqual([]);
 expect(canonicalPlatformCandidates([{...n(1),reference:'other'},{...n(2),procedure_url:'https://example.test'},{...n(3),is_update:true},{...n(4),source_url:'https://example.test'},{...n(5),published_at:undefined}])).toEqual([]);
});
test('existing scan enrichment calls bounded new RPC only for verified originals; does not make provider calls',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:1,error:null});
 expect(await enrichStoredSourceLinks({rpc} as never,a,[n(1)])).toBe(2);
 expect(rpc.mock.calls.map(x=>x[0])).toEqual(['verify_tender_source_links','verify_tender_platform_links']);
});
test('atomic existing generic link repair; protect manual/revised/custom/cross-workspace rows and audit rollback',async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
 for(const file of ['20261221200000_tenderloop.sql','20261224103000_tenderloop_atomic_source_revision.sql','20261229160000_tender_platform_link_backfill.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await db.query('insert into public.workspaces values($1),($2)',[a,b]);await db.exec('set role service_role');
 const put=async(i:number,workspace=a)=>{const x=n(i);await db.query("insert into public.tender_cases(workspace_id,source,external_id,reference,title,buyer,source_url,procedure_url,published_at,status,notes,offer_deadline) values($1,'bzp',$2,$3,$4,$5,$6,$7,$8,'observed','do not change','2027-01-05T10:00:00Z')",[workspace,x.external_id,x.reference,x.title,x.buyer,x.source_url,x.procedure_url,x.published_at])};
 for(let i=1;i<=7;i++)await put(i);await put(1,b);
 await db.query("update public.tender_cases set procedure_url='https://example.test/user-edit' where workspace_id=$1 and external_id=$2",[a,n(2).external_id]);
 await db.query("update public.tender_cases set source_revision_published_at='2026-12-11T00:00:00Z' where workspace_id=$1 and external_id=$2",[a,n(3).external_id]);
 await db.query("insert into public.tender_events(workspace_id,tender_id,kind,detail) select workspace_id,id,'case_changed','{\"fields\":[\"procedure_url\"]}'::jsonb from public.tender_cases where workspace_id=$1 and external_id=$2",[a,n(4).external_id]);
 await db.query("update public.tender_cases set title='Ręczna nazwa' where workspace_id=$1 and external_id=$2",[a,n(5).external_id]);
 await db.query("update public.tender_cases set procedure_url=$3 where workspace_id=$1 and external_id=$2",[a,n(7).external_id,n(6).official_platform_procedure_url]);
 const candidates=canonicalPlatformCandidates(Array.from({length:6},(_,i)=>n(i+1)));
 const run=async(entries:unknown[])=> (await db.query<{r:number}>('select public.verify_tender_platform_links($1,$2) r',[a,JSON.stringify(entries)])).rows[0].r;
 expect(await run(candidates)).toBe(1);expect(await run(candidates)).toBe(0);
 const rows=(await db.query<{workspace_id:string;external_id:string;procedure_url:string;status:string;notes:string}>('select workspace_id,external_id,procedure_url,status,notes from public.tender_cases')).rows;
 expect(rows.find(r=>r.workspace_id===a&&r.external_id===n(1).external_id)).toMatchObject({procedure_url:n(1).official_platform_procedure_url,status:'observed',notes:'do not change'});
 expect(rows.find(r=>r.workspace_id===b)).toMatchObject({procedure_url:n(1).procedure_url});
 for(const i of [3,4,5,6])expect(rows.find(r=>r.workspace_id===a&&r.external_id===n(i).external_id)?.procedure_url).toBe(n(i).procedure_url);
 const audit=(await db.query<{detail:Record<string,string>}>("select detail from public.tender_events where kind='source_link_verified'")).rows;
 expect(audit).toHaveLength(1);expect(audit[0].detail).toMatchObject({old_procedure_url:n(1).procedure_url,procedure_url:n(1).official_platform_procedure_url,source_url:n(1).source_url});
 await put(8);await db.exec("reset role;create function public.reject_audit() returns trigger language plpgsql as $$begin raise exception 'test audit rejection';end$$;create trigger reject_audit before insert on public.tender_events for each row execute function public.reject_audit();set role service_role");
 await expect(run(canonicalPlatformCandidates([n(8)]))).rejects.toThrow('test audit rejection');
 expect((await db.query<{procedure_url:string}>('select procedure_url from public.tender_cases where workspace_id=$1 and external_id=$2',[a,n(8).external_id])).rows[0].procedure_url).toBe(n(8).procedure_url);
 await db.exec('reset role;set role authenticated');await expect(run(candidates)).rejects.toThrow();
 }finally{await db.close()}
},30000);
