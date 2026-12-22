import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {parseAgendaQuery,agendaCursor,agendaRpcArgs,type AgendaItem} from "../lib/tenders/tender-agenda";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002";
const profile={center_lat:52.808,center_lon:17.199,radius_km:40},now=new Date("2026-12-22T22:00:00.000Z");
test("agenda validates bounded filters, time scope and cursor across pages",()=>{
 const q=parseAgendaQuery(new URLSearchParams("format=agenda"),a,profile,now);
 expect(q).toMatchObject({phase:"active",location:"local",days:30,period:"upcoming",from:now.toISOString(),to:"2027-01-21T22:00:00.000Z",kind:"all",limit:30});
 const cursor=agendaCursor(q,{kind:"offer",at:"2027-01-12T10:00:00.123456+01:00",tenderId:a,title:"test",status:"new",location_bucket:"inside"});
 const params=new URLSearchParams({format:"agenda",cursor});
 expect(parseAgendaQuery(params,a,profile,new Date(now.getTime()+60000))).toMatchObject({asOf:q.asOf,from:q.from,to:q.to,afterAt:"2027-01-12T10:00:00.123456+01:00",afterKind:"offer",afterId:a});
 expect(()=>parseAgendaQuery(params,b,profile,now)).toThrow();
 expect(()=>parseAgendaQuery(params,a,profile,new Date(now.getTime()+3600001))).toThrow();
 params.set("kind","visit");expect(()=>parseAgendaQuery(params,a,profile,now)).toThrow();
 const past=parseAgendaQuery(new URLSearchParams("format=agenda&period=past&days=7"),a,profile,now);
 expect(past).toMatchObject({from:"2026-12-15T22:00:00.000Z",to:q.asOf});
 for(const s of ["days=0","days=91","days=30&days=20","limit=101","limit=1&limit=2","kind=invalid","period=all","cursor=%","deadline=open"]){
  expect(()=>parseAgendaQuery(new URLSearchParams("format=agenda&"+s),a,profile,now)).toThrow();
 }
});
test("agenda exact current fields across workspace, dates and kinds, stable tied ordering, tenant and role boundaries",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
   create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
  for(const file of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql","20261222223000_tenderloop_deadline_agenda.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);
  const insert=async(workspace:string,title:string,lat:number|null,lon:number|null,offer:string|null,questions:string|null,visit:string|null,status="new",points:unknown=null)=>db.query(
   `insert into public.tender_cases(workspace_id,title,source,external_id,latitude,longitude,offer_deadline,questions_deadline,site_visit_at,created_at,status,worksite_set,location_review_status)
    values($1,$2,'manual',$2,$3,$4,$5,$6,$7,'2026-12-01T10:00:00Z',$8,$9,$10) returning id`,[workspace,title,lat,lon,offer,questions,visit,status,points,points?"multi_site":"pending"]);
  const future="2027-01-15T10:00:00Z",earlier="2026-12-23T09:00:00Z",past="2026-12-20T09:00:00Z";
  await db.query(`insert into public.tender_cases(workspace_id,title,source,external_id,latitude,longitude,offer_deadline,created_at)
    select $1,'Outside '||i,'bzp','outside-'||i,50.1,20.2,'2027-01-15T10:00Z', '2026-12-22T20:00:00Z' from generate_series(1,300) i`,[a]);
  const ids:string[]=[];
  for(let i=0;i<35;i++){
   const r=await insert(a,"Local "+i,52.8,17.2,future,future,future);
   ids.push((r.rows[0] as {id:string}).id);
  }
  await insert(a,"Early",52.8,17.2,earlier,null,null);
  await insert(a,"Past and future",52.8,17.2,past,earlier,null,"submitted");
  await insert(a,"Unknown deadline",52.8,17.2,null,null,null);
  await insert(a,"Very late",52.8,17.2,"2027-03-20T10:00:00Z",null,null);
  await insert(a,"Rejected",52.8,17.2,future,null,null,"rejected");
  await insert(b,"OTHER TENANT",52.8,17.2,future,null,null);
  await insert(a,"Past tied",52.8,17.2,past,past,past,"observed");
  const point={label:"Wągrowiec",latitude:52.8,longitude:17.2,accuracy_km:1,simc:"0000001",registry:"GUGiK PRNG",source:"BZP"};
  await insert(a,"Partial",null,null,future,null,null,"new",{completeness:"partial",expected_count:2,points:[point],unresolved:["nieustalone"]});
  await insert(a,"Mixed",null,null,future,null,null,"observed",{completeness:"complete",expected_count:2,points:[point,{...point,label:"Inne",latitude:50.1,longitude:20.2,simc:"0000002"}],unresolved:[]});
  // Stale activity entry is not another deadline; the current case fields control.
  await db.query("insert into public.tender_events(workspace_id,tender_id,kind,detail) values($1,$2,'deadline_changed',$3)",[a,ids[0],{old_deadline:"2026-12-24T10:00:00Z"}]);
  await db.exec("set role service_role");
  async function read(p:URLSearchParams,workspace=a){
   const q=parseAgendaQuery(p,workspace,profile,now),args=agendaRpcArgs(q);
   const fields=Object.keys(args),res=await db.query<{result:{deadlines:AgendaItem[];total:number;caseTotal:number;kindCounts:Record<string,number>}}>(
    "select public.read_tender_agenda("+fields.map((f,i)=>f+"=>$"+(i+1)).join(",")+") result",Object.values(args));
   return {q,...res.rows[0].result};
  }
  const p=new URLSearchParams("format=agenda&limit=10");
  const checked=await read(p);
  expect(checked).toMatchObject({total:108,caseTotal:38,kindCounts:{offer:37,questions:36,visit:35}});
  expect(checked.deadlines).toHaveLength(11);
  const found=new Set<string>(),all:AgendaItem[]=[];
  let current=checked;
  while(current.deadlines.length){
   const rows=current.deadlines.slice(0,10);
   for(const row of rows){const key=row.tenderId+row.kind;expect(found.has(key)).toBe(false);found.add(key);all.push(row);}
   if(current.deadlines.length<=10)break;
   p.set("cursor",agendaCursor(current.q,rows[rows.length-1]));
   if(found.size===10)await db.query("update public.tender_cases set updated_at='2026-12-22T21:00:00Z' where id=$1",[rows[0].tenderId]);
   current=await read(p);
  }
  expect(found.size).toBe(108);expect(all.slice(0,2).map(x=>x.title).sort()).toEqual(["Early","Past and future"]);
  expect(all.some(x=>x.at.includes("12-24"))).toBe(false);
  for(let i=1;i<all.length;i++)expect(Date.parse(all[i].at)).toBeGreaterThanOrEqual(Date.parse(all[i-1].at));
  const visits=await read(new URLSearchParams("format=agenda&kind=visit"));
  expect(visits).toMatchObject({total:35,caseTotal:35,kindCounts:{offer:37,questions:36,visit:35}});
  const pastParams=new URLSearchParams("format=agenda&period=past&limit=1");
  let previous=await read(pastParams);
  expect(previous).toMatchObject({total:4,caseTotal:2,kindCounts:{offer:2,questions:1,visit:1}});
  const pastKeys=new Set<string>();
  for(let i=0;i<4;i++){
    const row=previous.deadlines[0];pastKeys.add(row.tenderId+row.kind);
    if(previous.deadlines.length>1){pastParams.set("cursor",agendaCursor(previous.q,row));previous=await read(pastParams);}
  }
  expect(pastKeys.size).toBe(4);
  expect((await read(new URLSearchParams("format=agenda&location=partial"))).deadlines.map(t=>t.title)).toEqual(["Partial"]);
  expect((await read(new URLSearchParams("format=agenda&location=multi"))).deadlines.map(t=>t.title).sort()).toEqual(["Mixed","Partial"]);
  expect((await read(new URLSearchParams("format=agenda"),b)).deadlines.map(t=>t.title)).toEqual(["OTHER TENANT"]);
  const national=await read(new URLSearchParams("format=agenda&location=all"));
  expect(national.total).toBe(409);
  expect((await read(new URLSearchParams("format=agenda&phase=participating"))).deadlines.map(t=>t.title)).toEqual(["Past and future"]);
  for(const role of ["anon","authenticated"]){await db.exec("reset role;set role "+role);await expect(read(new URLSearchParams("format=agenda"))).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);
