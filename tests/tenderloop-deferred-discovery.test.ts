import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test,describe} from "vitest";
import {deferredSnapshot,plausibleDeferredWorksite,deferredAmendments} from "../lib/tenders/deferred-review";
import {extractBzpWorksite,type TenderFeedNotice} from "../lib/tenders/scanner";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002";
const profile={center_lat:52.808,center_lon:17.199,radius_km:40};
const now=new Date("2026-12-22T22:00:00Z");
const future="2027-01-20T10:00:00Z";
const notice=(id=1):TenderFeedNotice=>({source:"bzp",external_id:"2026/BZP "+String(id).padStart(8,"0")+"/01",source_url:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/10000000-0000-4000-8000-000000000011",title:"Remont obiektu w Wysokiej",reference:"ocds-148610-10000000-0000-4000-8000-"+String(id).padStart(12,"0"),buyer:"Zamawiający",published_at:"2026-12-22T10:00:00Z",offer_deadline:future,location_review_status:"ambiguous",location_review_source:"opis przedmiotu zamówienia",locality_query:"Wysoka",work_location:"Wysoka",location_review_reason:"Nazwa wieloznaczna"});
describe("plausible deferred worksites",()=>{
 test("admits only actual source clues with a near candidate, not a buyer region or an outside qualifier",()=>{
  expect(plausibleDeferredWorksite(notice(),profile)).toBe(true);
  for(const n of [{...notice(),locality_query:"Wysoka, powiat strzelecki"},{...notice(),locality_query:"Pruszków",region_hint:"PL30"},{...notice(),location_review_source:undefined,region_hint:"PL30"},{...notice(),location_review_source:"zapisane miejsce z ogłoszenia"},{...notice(),source_url:"https://example.test/notice"},{...notice(),external_id:"2026/BZP 00000001/02"},{...notice(),is_update:true}]){
   expect(plausibleDeferredWorksite(n,profile),n.locality_query).toBe(false);
  }
  expect(plausibleDeferredWorksite({...notice(),locality_query:"Wysoka, gmina Skoki"},profile)).toBe(true);
  expect(deferredSnapshot(notice(),null,now,profile)).toBeNull();
  expect(deferredSnapshot(notice(),"2026-12-21T10:00:00Z",now,profile)).toBeNull();
  const snap=deferredSnapshot({...notice(),region_hint:"PL30",latitude:52.8,longitude:17.2},future,now,profile)!;
  expect(snap.notice).not.toHaveProperty("region_hint");expect(snap.notice).not.toHaveProperty("latitude");
 });
 test("preserves current-procedure value provenance in deferred replay",()=>{
  const snap=deferredSnapshot({...notice(),official_value_pln:3949381.76,official_bzp_value_field:"4.1.6"},future,now,profile)!;
  expect(JSON.parse(JSON.stringify(snap.notice))).toMatchObject({official_value_pln:3949381.76,official_bzp_value_field:"4.1.6"});
 });
 test("admits the verified Bydgoszcz city area only when the actual PRG boundary may overlap, never a fake point",()=>{
  const title="Naprawa i konserwacja małej architektury i infrastruktury na terenach zieleni miejskiej w Bydgoszczy";
  const html=["Pakiet I – naprawa i konserwacja małej architektury na terenach zieleni miejskiej w Bydgoszczy.","Pakiet II – naprawa i konserwacja infrastruktury na terenach zieleni miejskiej w Bydgoszczy."].map(s=>`<h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>${s}</p><h3>4.2.6.) Główny kod CPV: 50800000-3</h3>`).join("");
  const evidence=extractBzpWorksite(title,html,undefined,{name:"Miasto Bydgoszcz",city:"Bydgoszcz",province:"PL04"});
  expect(evidence).toMatchObject({work_location:"Bydgoszcz – 2 części",location_review_status:"area",location_review_source:"opis przedmiotu zamówienia + GUGiK PRNG, SIMC 0928363"});
  const n={...notice(613457),locality_query:undefined,title,...evidence};const local={...profile,radius_km:60};
  expect(plausibleDeferredWorksite(n,local)).toBe(true);expect(plausibleDeferredWorksite(n,{...profile,radius_km:58})).toBe(false);
  expect(deferredSnapshot(n,future,now,local)?.notice).toMatchObject({work_location:"Bydgoszcz – 2 części",location_review_status:"area"});expect(deferredSnapshot(n,future,now,local)?.notice).not.toHaveProperty("latitude");
  for(const falseArea of [{...n,location_review_source:"opis przedmiotu zamówienia + GUGiK PRNG, SIMC 0969400"},{...n,work_location:"Poznań – obszar robót"},{...n,location_review_source:"tytuł ogłoszenia"},{...n,source_url:"https://example.test/a"},{...n,is_update:true},{...n,latitude:53.12417}])expect(plausibleDeferredWorksite(falseArea,local)).toBe(false);
 });

});
test("private durable queue caps admissions, claims ten once, retains latest deadline, cleans only its workspace",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
   create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
  for(const file of ["20261221200000_tenderloop.sql","20261222224500_tenderloop_deferred_discovery.sql","20261224103000_tenderloop_atomic_source_revision.sql","20261224153000_tenderloop_bzp_deadline_chain.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);await db.exec("set role service_role");
  const entry=(id:number)=>deferredSnapshot(notice(id),future,now,profile)!;
  const store=async(workspace:string,entries:unknown[],done:unknown[]=[],time=now.toISOString())=>(await db.query<{r:{queued:number;admitted:number;overflow:number;exhausted:number}}>("select public.store_tender_deferred_discovery($1,$2,$3,$4) r",[workspace,time,JSON.stringify(entries),JSON.stringify(done)])).rows[0].r;
  const claim=async(workspace:string,time:string)=>(await db.query<{r:{claims:Array<{external_id:string;offer_deadline:string;attempts:number}>}}>("select public.claim_tender_deferred_discovery($1,$2) r",[workspace,time])).rows[0].r.claims;
  for(let i=0;i<5;i++)expect(await store(a,Array.from({length:80},(_,j)=>entry(i*80+j+1)))).toMatchObject({queued:(i+1)*80,admitted:80,overflow:0});
  expect(await store(a,[entry(1),entry(401)])).toMatchObject({queued:400,admitted:0,overflow:1});
  expect(await store(b,[entry(1)])).toMatchObject({queued:1,admitted:1});
  expect(await claim(a,now.toISOString())).toHaveLength(0);
  const amendment=deferredAmendments([{...notice(4),external_id:"2026/BZP 00000004/02",prior_external_id:notice(4).external_id,is_update:true,published_at:"2026-12-22T23:00:00Z",previous_offer_deadline:future,offer_deadline:"2027-01-19T10:00:00Z"}]);
  expect(amendment).toHaveLength(1);
  const amendments=(await db.query<{r:{known:Array<{external_id:string;offer_deadline:string;revision_conflict:boolean}>}}>("select public.claim_tender_deferred_discovery($1,$2,$3) r",[a,"2026-12-22T23:00:00Z",JSON.stringify(amendment)])).rows[0].r;
  const amended=amendments.known.find(x=>x.external_id===notice(4).external_id)!;
  expect(new Date(amended.offer_deadline).toISOString()).toBe("2027-01-19T10:00:00.000Z");expect(amended.revision_conflict).toBe(false);

  // Exact prior identifier is not enough when the reference points elsewhere.
  const cross=deferredAmendments([{...notice(5),reference:notice(6).reference,external_id:"2026/BZP 00000005/02",prior_external_id:notice(5).external_id,is_update:true,published_at:"2026-12-22T23:10:00Z",previous_offer_deadline:future,offer_deadline:"2027-01-19T10:00:00Z"}]);
  const refused=(await db.query<{r:{known:Array<{external_id:string;revision_id:string|null}>}}>("select public.claim_tender_deferred_discovery($1,$2,$3) r",[a,"2026-12-22T23:10:00Z",JSON.stringify(cross)])).rows[0].r;
  expect(refused.known.find(x=>x.external_id===notice(5).external_id)?.revision_id).toBeNull();
  expect(refused.known.find(x=>x.external_id===notice(6).external_id)?.revision_id).toBeNull();
  // Same publication instant across storage batches conflicts, even if the
  // timestamp spelling is equivalent and arrival order differs.
  const same={...entry(7),revision_published_at:"2026-12-22T23:15:00Z",revision_id:"2026/BZP 00000007/02"};
  await store(a,[same]);await store(a,[{...same,revision_id:"2026/BZP 00000007/03",revision_published_at:"2026-12-23T00:15:00+01:00",offer_deadline:"2027-01-21T10:00:00Z"}]);
  expect((await db.query<{revision_conflict:boolean}>("select revision_conflict from public.tender_deferred_discovery where workspace_id=$1 and external_id=$2",[a,entry(7).external_id])).rows[0].revision_conflict).toBe(true);
  await store(a,[{...same,revision_published_at:"2026-12-22T23:16:00Z",revision_id:"2026/BZP 00000007/04"}]);
  expect((await db.query<{revision_conflict:boolean}>("select revision_conflict from public.tender_deferred_discovery where workspace_id=$1 and external_id=$2",[a,entry(7).external_id])).rows[0].revision_conflict).toBe(false);

  const due="2026-12-23T00:00:00Z";
  const claimed=await claim(a,due);expect(claimed).toHaveLength(10);expect(claimed.every(x=>x.attempts===1)).toBe(true);
  const again=await claim(a,due);expect(again).toHaveLength(10);expect(again.every(x=>!claimed.some(y=>y.external_id===x.external_id))).toBe(true);
  expect(await claim(b,due)).toHaveLength(1);
  const revised={...entry(1),offer_deadline:"2027-02-01T10:00:00Z",revision_published_at:"2026-12-23T01:00:00Z",revision_id:"2026/BZP 00000001/02"};
  await store(a,[revised]);await store(a,[entry(1)]);
  const stored=await db.query<{due:string}>("select offer_deadline::text due from public.tender_deferred_discovery where workspace_id=$1 and external_id=$2",[a,entry(1).external_id]);
  expect(stored.rows[0].due).toContain("2027-02-01");
  await db.query("insert into public.tender_cases(workspace_id,title,source,external_id,status) values($1,'manual decision','bzp',$2,'formal')",[a,entry(2).external_id]);
  expect(await store(a,[],[{source:"bzp",external_id:entry(3).external_id}])).toMatchObject({queued:398});
  expect((await db.query("select status from public.tender_cases where workspace_id=$1",[a])).rows).toEqual([{status:"formal"}]);
  expect(await store(b,[])).toMatchObject({queued:1});
  expect(await store(a,[],[],"2027-01-21T00:00:00Z")).toMatchObject({queued:1});
  await db.exec("reset role;set role authenticated");
  await expect(db.query("select * from public.tender_deferred_discovery")).rejects.toThrow();
  await expect(db.query("select public.claim_tender_deferred_discovery($1,$2)",[a,due])).rejects.toThrow();
 }finally{await db.close();}
},30000);
test("BZP deferred revisions cannot replace a current API deadline with a disconnected historical amendment",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
  for(const file of ["20261221200000_tenderloop.sql","20261222224500_tenderloop_deferred_discovery.sql","20261224103000_tenderloop_atomic_source_revision.sql","20261224153000_tenderloop_bzp_deadline_chain.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);await db.exec("set role service_role");
  const original=notice(42),entry=deferredSnapshot(original,future,now,profile)!;
  await db.query("select public.store_tender_deferred_discovery($1,$2,$3,'[]'::jsonb)",[a,now.toISOString(),JSON.stringify([entry])]);
  await db.query("select public.store_tender_deferred_discovery($1,$2,$3,'[]'::jsonb)",[b,now.toISOString(),JSON.stringify([entry])]);
  const amend=(id:number,published:string,before:string,after:string)=>({...original,is_update:true,external_id:"2026/BZP "+String(id).padStart(8,"0")+"/01",prior_external_id:original.external_id,published_at:published,previous_offer_deadline:before,offer_deadline:after});
  const old=amend(43,"2026-12-22T23:00:00Z","2027-01-02T10:00:00Z","2027-01-10T10:00:00Z");
  const confirm=amend(44,"2026-12-23T00:00:00Z",old.offer_deadline!,future);
  const claim=async(rows:Parameters<typeof deferredAmendments>[0])=>(await db.query<{r:{claims:unknown[];known:Array<{offer_deadline:string;revision_conflict:boolean;revision_id:string|null}>}}>("select public.claim_tender_deferred_discovery($1,$2,$3) r",[a,"2026-12-23T03:00:00Z",JSON.stringify(deferredAmendments(rows))])).rows[0].r;
  let result=await claim([old]);expect(result.claims).toEqual([]);expect(result.known[0]).toMatchObject({revision_conflict:true,revision_id:null});expect(new Date(result.known[0].offer_deadline).toISOString()).toBe(new Date(future).toISOString());
  // An old storage batch cannot clear a newer unresolved conflict.
  await db.query("select public.store_tender_deferred_discovery($1,$2,$3,'[]'::jsonb)",[a,now.toISOString(),JSON.stringify([{...entry,offer_deadline:old.offer_deadline,revision_published_at:"2026-12-22T22:30:00Z",revision_id:old.external_id}])]);
  result=await claim([]);expect(result.known[0]).toMatchObject({revision_conflict:true,revision_id:null});
  result=await claim([confirm]);expect(result.known[0]).toMatchObject({revision_conflict:false,revision_id:confirm.external_id});expect(new Date(result.known[0].offer_deadline).toISOString()).toBe(new Date(future).toISOString());
  result=await claim([old]);expect(result.known[0]).toMatchObject({revision_conflict:false,revision_id:confirm.external_id});
  const malformed={...amend(45,"2026-12-23T01:00:00Z",future,future),offer_deadline:undefined,deadline_evidence_invalid:true};
  result=await claim([malformed]);expect(result.known[0]).toMatchObject({revision_conflict:true,revision_id:confirm.external_id});
  expect((await db.query<{revision_conflict:boolean}>("select revision_conflict from public.tender_deferred_discovery where workspace_id=$1",[b])).rows[0].revision_conflict).toBe(false);
  await db.exec("reset role;set role authenticated");
  await expect(db.query("select public.claim_tender_deferred_discovery($1,$2)",[a,now.toISOString()])).rejects.toThrow();
 }finally{await db.close();}
},30000);

test("admits confirmed municipal area only as unpinned review, not an arbitrary town label",()=>{
 const area={...notice(),source:"bzp" as const,work_location:"gmina Czerniejewo, woj. wielkopolskie",location_review_status:"area" as const,locality_query:undefined,location_review_source:"obszar gminy w tytule i opisie przedmiotu zamówienia"};
 const center={...profile,radius_km:60};
 expect(plausibleDeferredWorksite(area,center)).toBe(true);
 expect(deferredSnapshot(area,future,now,center)?.notice).toMatchObject({location_review_status:"area",work_location:area.work_location});
 expect(deferredSnapshot(area,future,now,center)?.notice).not.toHaveProperty("latitude");
 for(const n of [{...area,work_location:"gmina Czerniejewo, woj. kujawsko-pomorskie"},{...area,work_location:"gmina Zakopane, woj. małopolskie"},{...area,location_review_source:"tytuł ogłoszenia"},{...area,latitude:52.4,longitude:17.3}])expect(plausibleDeferredWorksite(n,center)).toBe(false);
});
