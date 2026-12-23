import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {classifyPlannedValue,parsePlannedValue} from "../lib/tenders/planned-value";
const plan_ref="2026/BZP 00025184/11/P",title="Przebudowa ulicy W. Janta – Połczyńskiego w Łeknie";
const source_url="https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00025184%2F11%2FP#page=3";
const tender={source:"bzp",external_id:"2026/BZP 00582494/01",title,location_review_status:"located",worksite_set:null};
const items=[
 {position:"1.1.18",amount_pln:"1054030.01",plan_title:"Przebudowa ulicy W. Janta - Połczyńskiego w Łeknie",notice_title:"Przebudowa ulicy W. Janta - Połczyńskiego w Łeknie",source_url,evidence:"Plan p.3, kwota netto; https://bip-v1-files.idcom-jst.pl/sites/47096/wiadomosci/861051/files/2026_bzp_00025184_11_p.pdf#page=3"},
 {position:"1.1.19",amount_pln:"394801.59",plan_title:"Budowa kanalizacji sanitarnej i sieci wodociągowej w Łeknie",notice_title:"Budowa kanalizacji sanitarnej i sieci wodociągowej w Łeknie",source_url,evidence:"Plan p.3, kwota netto; BZP 2.9–2.10"}
];
const evidence={plan_ref,notice_plan_ref:plan_ref,notice_plan_title:title,notice_plan_positions:["1.1.18","1.1.19"],items,confirmed:true,whole_scope:true,no_overlap:true,single_position:false,evidence:"Dwa odrębne zadania wskazane w ogłoszeniu, cały zakres jednej oferty."};
test("Łekno exact multi-position sum, not a budget, no partial/duplicate/other version",()=>{
 const parsed=parsePlannedValue(evidence,tender)!;
 expect(parsed).toMatchObject({amount_pln:1448831.60,position:"1.1.18",plan_ref,single_position:false,items:[{...items[0],amount_pln:1054030.01},{...items[1],amount_pln:394801.59}]});
 for(const bad of [{...evidence,items:[items[0]]},{...evidence,items:[items[0],items[0]]},{...evidence,notice_plan_positions:["1.1.18","1.1.17"]},{...evidence,notice_plan_positions:["1.1.18","1.1.19","1.1.20"]},{...evidence,notice_plan_positions:["1.1.18","1.1.18"]},{...evidence,no_overlap:false},{...evidence,whole_scope:false},{...evidence,notice_plan_ref:"2026/BZP 00025184/10/P"},{...evidence,items:[items[0],{...items[1],source_url:source_url.replace("%2F11%2F","%2F10%2F")}]},{...evidence,items:[items[0],{...items[1],notice_title:"Inna inwestycja"}]}])expect(parsePlannedValue(bad,tender)).toBeNull();
 const row={planned_value_pln:parsed.amount_pln,planned_value_plan_ref:parsed.plan_ref,planned_value_position:parsed.position,planned_value_source_url:parsed.source_url,planned_value_evidence:parsed.evidence,planned_value_recorded_at:"2026-12-23T12:00:00Z",planned_value_items:"items" in parsed?parsed.items:undefined};
 expect(classifyPlannedValue(row)).toBe("$$"); expect(classifyPlannedValue({...row,planned_value_pln:500000})).toBeNull();expect(classifyPlannedValue({...row,value_pln:485000})).toBeNull();
});
test("Gołańcz plan number year 2025 valid for original 2026 notice; inclusive $ threshold",()=>{
 const title="Budowa garażu",ref="2025/BZP 00631672/03/P",source_url="https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2025%2FBZP+00631672%2F03%2FP#page=4";
 const data=parsePlannedValue({amount_pln:500000,plan_ref:ref,position:"1.1.8",source_url,evidence:"Plan p.4, kwota bez VAT; oficjalny BIP.",plan_title:title,notice_plan_ref:ref,notice_plan_position:"1.1.8",notice_plan_title:title,confirmed:true,whole_scope:true,single_position:true},{...tender,title,external_id:"2026/BZP 00581262/01"});
 expect(data).not.toBeNull();expect(classifyPlannedValue({planned_value_pln:500000,planned_value_plan_ref:ref,planned_value_position:"1.1.8",planned_value_source_url:source_url,planned_value_evidence:"Plan p.4",planned_value_recorded_at:"2026-12-23T12:00:00Z"})).toBe("$");
});
test("multi SQL atomically stores exact total, prohibits mismatching total/duplicate/partial, clears",async()=>{
 const db=new PGlite(),a="10000000-0000-4000-8000-000000000001",actor="10000000-0000-4000-8000-000000000003";
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
  for(const file of ["20261221200000_tenderloop.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261223004000_tenderloop_planned_value.sql","20261223012000_tenderloop_multi_planned_value.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1)",[a]);await db.exec("set role service_role");
  const row=(await db.query<{id:string;updated_at:string}>("insert into public.tender_cases(workspace_id,source,external_id,title,status,latitude,longitude) values($1,'bzp',$2,$3,'formal',52.6,17.2) returning id,updated_at",[a,tender.external_id,title])).rows[0];
  const p={...parsePlannedValue(evidence,tender),case_title:title};
  const run=async(stamp:unknown,plan:unknown)=>(await db.query<{r:Record<string,unknown>|null}>("select public.set_tender_planned_value($1,$2,$3,$4,$5) r",[a,row.id,actor,stamp,plan===null?null:JSON.stringify(plan)])).rows[0].r;
  const saved=await run(row.updated_at,p);expect(saved).toMatchObject({planned_value_pln:1448831.60,status:"formal",value_pln:null});
  await expect(run(saved!.updated_at,{...p,amount_pln:500000})).rejects.toThrow();
  await expect(run(saved!.updated_at,{...p,notice_plan_positions:["1.1.18","1.1.18"]})).rejects.toThrow();
  await expect(db.query("update public.tender_cases set planned_value_pln=500000 where id=$1",[row.id])).rejects.toThrow();
  const cleared=await run(saved!.updated_at,null);expect(cleared).toMatchObject({planned_value_pln:null,planned_value_items:null});
  await db.exec("reset role;set role authenticated");await expect(run(cleared!.updated_at,p)).rejects.toThrow();
 }finally{await db.close();}
},30000);
