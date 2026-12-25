import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {extractBzpFormalEvidence} from "../lib/tenders/notice-formal";
import {parseFavoriteCriteria} from "../lib/tenders/saved-filters";
import {parseIndexQuery,indexCursor,advancedIndexRpcArgs,excludedIndexRpcArgs} from "../lib/tenders/tender-index";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",now=new Date("2026-12-25T09:00Z");
const profile={center_lat:52.808,center_lon:17.199,radius_km:60};
const published="2026-12-20T08:30:00.000Z";
const evidence=extractBzpFormalEvidence("6.4.) Zamawiający wymaga wadium: Nie 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Nie")!;
test("source-confirmed filter is a distinct saved criterion and cursor scope",()=>{
 const c={phase:"active",deadline:"open",location:"local",q:"",radius:60,cpv:"45",wadium:"confirmed_no"};
 expect(parseFavoriteCriteria(c)).toEqual(c);
 const p=new URLSearchParams("format=index&wadium=confirmed_no"),q=parseIndexQuery(p,a,profile,now);
 p.set("cursor",indexCursor(q,{id:a,created_at:"2026-12-21T01:00:00Z"}));p.set("wadium","zero");
 expect(()=>parseIndexQuery(p,a,profile,now)).toThrow();
});
test("whole index/map certifies exact original source only; conflicts, revisions, historical flags and manual zero never qualify",async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;create table auth.users(id uuid primary key);create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
 const migrations=["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql","20261222223000_tenderloop_deadline_agenda.sql","20261223131000_tenderloop_search_intent.sql"];
 for(const file of migrations)await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 await db.exec("alter table public.tender_cases add column source_revision_published_at timestamptz");
 for(const file of ["20261225064000_tender_favorite_filters.sql","20261225074000_tender_excluded_index.sql","20261225084000_tender_no_wadium.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 await db.query("insert into public.workspaces values($1),($2)",[a,b]);
 let seq=0;
 async function add(ws:string,name:string,opts:{wadium?:number;source?:string;rev?:string;quote?:unknown;noEvent?:boolean;url?:string;date?:string;eventType?:string;duplicate?:boolean}={}){
  const ext="2026/BZP "+String(++seq).padStart(8,"0")+"/01",url=opts.url??("https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/"+encodeURIComponent(ext));
  const id=(await db.query<{id:string}>("insert into public.tender_cases(workspace_id,title,source,external_id,source_url,published_at,latitude,longitude,offer_deadline,created_at,original_cpv_codes,wadium,source_revision_published_at) values($1,$2,$3,$4,$5,$6,52.8,17.2,'2027-01-02','2026-12-21',array['45231300'],$7,$8) returning id",[ws,name,opts.source??"bzp",ext,url,published,opts.wadium??null,opts.rev??null])).rows[0].id;
  const detail={source_url:url,notice_external_id:ext,notice_published_at:opts.date??published,original_formal_evidence:opts.quote??evidence};
  if(!opts.noEvent)await db.query("insert into public.tender_events(workspace_id,tender_id,kind,detail,created_at) values($1,$2,'source_added',$3,'2026-12-21T01:00Z')",[ws,id,detail]);
  if(opts.duplicate||opts.eventType)await db.query("insert into public.tender_events(workspace_id,tender_id,kind,detail,created_at) values($1,$2,$3,'{}','2026-12-22')",[ws,id,opts.eventType??"source_added"]);
  return id;
 }
 const valid=await add(a,"Kanalizacja"),validZero=await add(a,"Rury bez montażu",{wadium:0}),manual=await add(a,"Manual zero",{wadium:0,noEvent:true}),stale=await add(a,"Amended",{rev:"2026-12-22"}),other=await add(b,"Other"),positive=await add(a,"Positive conflict",{wadium:100}),clarified=await add(a,"Clarified",{eventType:"clarification_logged"}),sourceChange=await add(a,"Source changed",{eventType:"source_change"}),old=await add(a,"Legacy flag",{quote:{...evidence,wadiumNoQuote:undefined}}),wrongSource=await add(a,"Wrong source",{source:"manual"}),wrongUrl=await add(a,"Wrong URL",{url:"https://example.test/1"}),wrongDate=await add(a,"Wrong date",{date:"2026-12-19T08:30:00.000Z"}),duplicate=await add(a,"Duplicate",{duplicate:true}),bad=await add(a,"Contradiction",{quote:{...evidence,wadiumAmount:100}});
 await db.exec("set role service_role");
 type Row={id:string;created_at:string;wadium_no_evidence:{quote:string;source:string;notice:string}|null};
 async function read(p:URLSearchParams){const q=parseIndexQuery(p,a,profile,now),args=q.exclusions?excludedIndexRpcArgs(q):advancedIndexRpcArgs(q);return {q,...(await db.query<{r:{total:number;workspaceTotal:number;mapTotal:number;excludedTotal?:number;tenders:Row[]}}>("select public."+(q.exclusions?"read_tender_index_excluded":"read_tender_index_filtered")+"("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") r",Object.entries(args).map(([k,v])=>k==="p_exclusions"?JSON.stringify(v):v))).rows[0].r};}
 const p=new URLSearchParams("format=index&cpv=45&wadium=confirmed_no&limit=1"),first=await read(p);
 expect(first.total).toBe(2);expect(first.mapTotal).toBe(2);expect(first.tenders.map(r=>r.id).sort()).toEqual([valid,validZero].sort());
 expect(first.tenders.every(r=>r.wadium_no_evidence?.quote===evidence.wadiumNoQuote&&r.wadium_no_evidence?.source.startsWith("https://ezamowienia.gov.pl/"))).toBe(true);
 p.set("cursor",indexCursor(first.q,first.tenders[0]));expect((await read(p)).tenders.map(x=>x.id)).toEqual([first.tenders[1].id]);
 const map=await read(new URLSearchParams({format:"map",cpv:"4523",wadium:"confirmed_no",exclusions:JSON.stringify({mode:"visible",phrases:["bez montazu"],ids:[],exceptions:[]})}));
 expect(map.total).toBe(1);expect(map.mapTotal).toBe(1);expect(map.excludedTotal).toBe(1);expect(map.tenders[0].id).toBe(valid);
 const zero=await read(new URLSearchParams("wadium=zero"));expect(zero.tenders.map(x=>x.id).sort()).toEqual([validZero,manual].sort());
 const unknownAmount=await read(new URLSearchParams("wadium=unknown"));expect(unknownAmount.tenders.some(x=>x.id===old)).toBe(true);
 expect(first.tenders.some(x=>[manual,stale,other,positive,clarified,sourceChange,old,wrongSource,wrongUrl,wrongDate,duplicate,bad].includes(x.id))).toBe(false);
 await db.exec("reset role;set role authenticated");
 await expect(read(new URLSearchParams("wadium=confirmed_no"))).rejects.toMatchObject({code:"42501"});
 await expect(db.query("select public.tender_no_wadium_evidence(null::public.tender_cases,now())")).rejects.toMatchObject({code:"42501"});
 }finally{await db.close();}
},20000);
