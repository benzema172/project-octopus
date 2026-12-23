import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {canonicalSourceCandidates,enrichStoredSourceLinks,legacyBzpUrl} from "../lib/tenders/source-link-enrichment";
type Db=Parameters<typeof enrichStoredSourceLinks>[0];
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002";
const notice={source:"bzp",external_id:"2026/BZP 00611141/01",title:"Adaptacja północnego skrzydła pałacu w Owińskach na cele aktywizacji społecznej i gospodarczej",source_url:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/08df5f73-2e36-d8da-2a2b-3b0001dab30f"};
const variant=(i:number)=>({...notice,external_id:"2026/BZP "+String(i).padStart(8,"0")+"/01",title:"Roboty "+i,source_url:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/10000000-0000-4000-8000-"+String(i).padStart(12,"0")});
test("canonical original and exact official URL shape, conflicting duplicate IDs and objects excluded",()=>{
 expect(canonicalSourceCandidates([notice,notice])).toHaveLength(1);
 expect(legacyBzpUrl(notice.external_id)).toBe("https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2026%2FBZP%2000611141%2F01");
 for(const n of [{...notice,source:"ted"},{...notice,is_update:true},{...notice,external_id:notice.external_id.replace("/01","/02")},{...notice,source_url:legacyBzpUrl(notice.external_id)},{...notice,source_url:notice.source_url+"?tracking=foo"},{...notice,source_url:notice.source_url.replace("ezamowienia.gov.pl","evil.example")},{...notice,title:""}])expect(canonicalSourceCandidates([n])).toEqual([]);
 expect(canonicalSourceCandidates([notice,{...notice,title:"Inny zakres"}])).toEqual([]);
 expect(canonicalSourceCandidates([notice,{...notice,external_id:variant(1).external_id}])).toEqual([]);
 expect(canonicalSourceCandidates([notice,{...notice,source_url:variant(1).source_url}])).toEqual([]);
});
test("bounded batches, no reads for irrelevant notice, no additional provider",async()=>{
 const rpc=vi.fn().mockResolvedValue({data:1,error:null}),db={rpc} as unknown as Db;
 expect(await enrichStoredSourceLinks(db,a,[{...notice,is_update:true}])).toBe(0);
 expect(rpc).not.toHaveBeenCalled();
 expect(await enrichStoredSourceLinks(db,a,Array.from({length:401},(_,i)=>variant(i+1)))).toBe(3);
 expect(rpc.mock.calls.map(x=>[x[0],x[1].p_workspace_id,x[1].p_candidates.length])).toEqual([["verify_tender_source_links",a,200],["verify_tender_source_links",a,200],["verify_tender_source_links",a,1]]);
});
test("atomic source-only CAS and audit preserve stage, title, coordinates, deadline, manual/custom/canonical and other workspace",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
   create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
  for(const file of ["20261221200000_tenderloop.sql","20261222231500_tenderloop_source_links.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);await db.exec("set role service_role");
  const insert=async(workspace:string,n:typeof notice,status:string,url:string,title=n.title)=>db.query(
   "insert into public.tender_cases(workspace_id,source,external_id,title,source_url,status,offer_deadline,latitude,longitude,notes) values($1,'bzp',$2,$3,$4,$5,'2027-01-22T10:00:00Z',52.8,17.2,'manual')",
   [workspace,n.external_id,title,url,status]);
  await insert(a,notice,"formal",legacyBzpUrl(notice.external_id));
  await insert(b,notice,"observed",legacyBzpUrl(notice.external_id));
  await insert(a,variant(1),"observed",legacyBzpUrl(variant(1).external_id));
  await insert(a,variant(2),"observed","https://platformazakupowa.pl/transakcja/12345");
  await insert(a,variant(3),"new",variant(3).source_url);
  await insert(a,variant(4),"new",legacyBzpUrl(variant(4).external_id),"Ręcznie zmieniona nazwa");
  await insert(a,variant(5),"new",legacyBzpUrl(variant(5).external_id));
  // Simulate a user edit after loading the feed but before the SQL CAS.
  await db.query("update public.tender_cases set source_url='https://example.test/user-edit' where workspace_id=$1 and external_id=$2",[a,variant(5).external_id]);
  const candidates=canonicalSourceCandidates([notice,...Array.from({length:5},(_,i)=>variant(i+1))]);
  const run=async(entries:unknown[])=> (await db.query<{r:number}>("select public.verify_tender_source_links($1,$2) r",[a,JSON.stringify(entries)])).rows[0].r;
  expect(await run(candidates)).toBe(2);expect(await run(candidates)).toBe(0);
  const rows=(await db.query<{workspace_id:string;external_id:string;source_url:string;status:string;latitude:number;longitude:number;offer_deadline:string;notes:string}>("select workspace_id,external_id,source_url,status,latitude,longitude,offer_deadline::text,notes from public.tender_cases order by workspace_id,external_id")).rows;
  const actual=rows.find(r=>r.workspace_id===a&&r.external_id===notice.external_id)!;
  expect(actual).toMatchObject({source_url:notice.source_url,status:"formal",latitude:52.8,longitude:17.2,notes:"manual"});expect(actual.offer_deadline).toContain("2027-01-22");
  expect(rows.find(r=>r.workspace_id===b)?.source_url).toBe(legacyBzpUrl(notice.external_id));
  expect(rows.find(r=>r.external_id===variant(2).external_id)?.source_url).toBe("https://platformazakupowa.pl/transakcja/12345");
  expect(rows.find(r=>r.external_id===variant(4).external_id)?.source_url).toBe(legacyBzpUrl(variant(4).external_id));
  expect(rows.find(r=>r.external_id===variant(5).external_id)?.source_url).toBe("https://example.test/user-edit");
  const audit=(await db.query<{kind:string;detail:Record<string,string>}>("select kind,detail from public.tender_events where workspace_id=$1",[a])).rows;
  expect(audit).toHaveLength(2);expect(audit.find(x=>x.detail.external_id===notice.external_id)).toMatchObject({kind:"source_link_verified",detail:{old_source_url:legacyBzpUrl(notice.external_id),source_url:notice.source_url,evidence:"fresh_official_bzp_object_id"}});
  // Fail the audit insert and verify the link update itself rolls back.
  await insert(a,variant(6),"new",legacyBzpUrl(variant(6).external_id));
  await db.exec("reset role;create function public.reject_source_audit() returns trigger language plpgsql as $$begin raise exception 'test audit rejection';end$$;create trigger reject_source_audit before insert on public.tender_events for each row execute function public.reject_source_audit();set role service_role");
  await expect(run(canonicalSourceCandidates([variant(6)]))).rejects.toThrow("test audit rejection");
  expect((await db.query<{source_url:string}>("select source_url from public.tender_cases where workspace_id=$1 and external_id=$2",[a,variant(6).external_id])).rows[0].source_url).toBe(legacyBzpUrl(variant(6).external_id));
  await db.exec("reset role;set role authenticated");await expect(db.query("select public.verify_tender_source_links($1,$2)",[a,JSON.stringify(candidates)])).rejects.toThrow();
 }finally{await db.close();}
},30000);
