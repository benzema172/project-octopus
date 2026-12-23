import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {classifyPlannedValue,parsePlannedValue,officialPlanUrl,EMPTY_PLANNED_VALUE} from "../lib/tenders/planned-value";
const title="„Zapobieganie zmianom klimatycznym w Kiszkowie poprzez zagospodarowanie terenów zielonych wraz z małą architekturą oraz intercepcję szaty roślinnej w parku przy ul. Pobiedziskiej”";
const source_url="https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00001447%2F03%2FP#page=3";
const plan_ref="2026/BZP 00001447/03/P",position="1.1.13";
const tender={source:"bzp",external_id:"2026/BZP 00600348/01",title,location_review_status:"located",worksite_set:null};
const evidence={amount_pln:180000,plan_ref,position,source_url,evidence:"Oficjalny plan v3, 16.12.2026, p.3, poz.1.1.13, 180 000,00 PLN netto; identyczny zakres, 4.1.4 i 4.1.8 Nie.",plan_title:title,notice_plan_ref:plan_ref,notice_plan_position:position,notice_plan_title:title,confirmed:true,whole_scope:true,single_position:true};
test("actual Kiszkowo unique position, exact title, canonical PDF and explicit complete confirmation",()=>{
 const parsed=parsePlannedValue(evidence,tender)!;expect(parsed).toMatchObject({amount_pln:180000,plan_ref,position,source_url});
 for(const bad of [{...evidence,confirmed:false},{...evidence,whole_scope:false},{...evidence,single_position:false},{...evidence,notice_plan_ref:"2026/BZP 00001447/02/P"},{...evidence,notice_plan_position:"1.1.12"},{...evidence,plan_title:"Inna inwestycja"},{...evidence,notice_plan_title:"Część inwestycji"},{...evidence,source_url:source_url.replace("ezamowienia.gov.pl","evil.example")},{...evidence,source_url:source_url.replace("%2F03%2F","%2F02%2F")},{...evidence,source_url:source_url.replace("#page=3","&other=1#page=3")},{...evidence,amount_pln:-1}]){
  expect(parsePlannedValue(bad,tender)).toBeNull();
 }
 for(const bad of [{...tender,source:"manual"},{...tender,external_id:"2026/BZP 00600348/02"},{...tender,worksite_set:{}},{...tender,location_review_status:"area"},{...tender,location_review_status:"multi_site"},{...tender,title:"Potasze – inna część"}])expect(parsePlannedValue(evidence,bad)).toBeNull();
 expect(officialPlanUrl(source_url,plan_ref)).toBe(source_url);
});
test("planned tier distinct, official/manual amount has precedence, unknown remains unknown",()=>{
 const planned={planned_value_pln:180000,planned_value_plan_ref:plan_ref,planned_value_position:position,planned_value_source_url:source_url,planned_value_evidence:evidence.evidence,planned_value_recorded_at:"2026-12-22T23:00:00Z"};
 expect(classifyPlannedValue(planned)).toBe("$");expect(classifyPlannedValue(planned,{value_low_max_pln:100000,value_mid_max_pln:200000})).toBe("$$");
 expect(classifyPlannedValue({...planned,value_pln:400000})).toBeNull();
 expect(classifyPlannedValue({...planned,worksite_set:{}})).toBeNull();
 expect(classifyPlannedValue({...planned,location_review_status:"area"})).toBeNull();
 expect(classifyPlannedValue({...planned,...EMPTY_PLANNED_VALUE})).toBeNull();
});
test("private additive schema, atomic manual confirmation, CAS, audit, separate official value and clear",async()=>{
 const db=new PGlite(),a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",actor="10000000-0000-4000-8000-000000000003";
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
   create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
  for(const file of ["20261221200000_tenderloop.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261223004000_tenderloop_planned_value.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);await db.exec("set role service_role");
  const row=(await db.query<{id:string;updated_at:string}>("insert into public.tender_cases(workspace_id,source,external_id,title,status,latitude,longitude) values($1,'bzp',$2,$3,'formal',52.6,17.2) returning id,updated_at",[a,tender.external_id,title])).rows[0];
  const p={...parsePlannedValue(evidence,tender),case_title:title};
  const run=async(workspace:string,stamp:unknown,plan:unknown)=>(await db.query<{r:Record<string,unknown>|null}>("select public.set_tender_planned_value($1,$2,$3,$4,$5) r",[workspace,row.id,actor,stamp,plan===null?null:JSON.stringify(plan)])).rows[0].r;
  expect(await run(b,row.updated_at,p)).toBeNull();
  const saved=await run(a,row.updated_at,p);expect(saved).toMatchObject({planned_value_pln:180000,planned_value_plan_ref:plan_ref,planned_value_position:position,status:"formal",latitude:52.6,longitude:17.2,value_pln:null});
  expect(await run(a,"2020-01-01T00:00:00Z",p)).toBeNull();
  await expect(run(a,saved!.updated_at,{...p,plan_ref:"2026/BZP 00001447/02/P"})).rejects.toThrow();
  await expect(db.query("update public.tender_cases set planned_value_source_url='https://evil.example' where id=$1",[row.id])).rejects.toThrow();
  await db.query("update public.tender_cases set value_pln=500000,value_basis='net',value_kind='official_estimate',value_source_url='https://ezamowienia.gov.pl/notice',value_evidence='official',value_recorded_at=now() where id=$1",[row.id]);
  const current=(await db.query<{updated_at:string}>("select updated_at from public.tender_cases where id=$1",[row.id])).rows[0];
  const clear=await run(a,current.updated_at,null);expect(clear).toMatchObject({planned_value_pln:null,value_pln:500000,status:"formal"});
  const audit=(await db.query("select kind,detail from public.tender_events where workspace_id=$1 and tender_id=$2",[a,row.id])).rows;
  expect(audit).toHaveLength(2);expect(audit[0]).toMatchObject({kind:"tender_planned_value_changed"});expect(audit).toEqual(expect.arrayContaining([expect.objectContaining({detail:expect.objectContaining({previous:expect.objectContaining({amount_pln:180000}),current:null})})]));
  await db.exec("reset role;set role authenticated");await expect(db.query("select public.set_tender_planned_value($1,$2,$3,$4,$5)",[a,row.id,actor,current.updated_at,JSON.stringify(p)])).rejects.toThrow();
 }finally{await db.close();}
},30000);
