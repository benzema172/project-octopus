import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test,describe} from "vitest";
import {parseIndexQuery,indexCursor,indexRpcArgs} from "../lib/tenders/tender-index";
import {KANBAN_DEFAULTS,kanbanQuery,validateKanbanPage,kanbanColumns} from "../components/company/tender-kanban";
import {tenderLocation} from "../components/company/tender-loop-view";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002";
const profile={center_lat:52.808,center_lon:17.199,radius_km:40};
const now=new Date("2026-12-22T22:00:00.000Z");
describe("Index parameter validation and cursor",()=>{
 test("bounded defaults and filter-aware immutable cursor keep the time snapshot",()=>{
  const q=parseIndexQuery(new URLSearchParams("format=index"),a,profile,now);
  expect(q).toMatchObject({phase:"active",deadline:"open",location:"local",radius:40,limit:30,asOf:now.toISOString()});
  const cursor=indexCursor(q,{id:a,created_at:"2026-12-22T21:59:59.123456+00:00"});
  const params=new URLSearchParams({format:"index",cursor});
  expect(parseIndexQuery(params,a,profile,new Date(now.getTime()+1000))).toMatchObject({afterId:a,afterCreated:"2026-12-22T21:59:59.123456+00:00",asOf:now.toISOString()});
  expect(()=>parseIndexQuery(params,b,profile,now)).toThrow();
  params.set("radius","150");expect(()=>parseIndexQuery(params,a,profile,now)).toThrow();
  params.delete("radius");expect(()=>parseIndexQuery(params,a,profile,new Date(now.getTime()+3600001))).toThrow();
 });
 test("rejects malformed, crossed and oversized inputs without interpolating search",()=>{
  for(const s of ["format=index&limit=101","format=map&limit=251","format=map&cursor=abcd","format=index&radius=0","format=index&radius=151","format=index&phase=none","format=index&deadline=none","format=index&location=none","format=index&location=all&location=local","format=index&cursor=%","format=index&q="+ "x".repeat(101)]){
   expect(()=>parseIndexQuery(new URLSearchParams(s),a,profile,now)).toThrow();
  }
  expect(indexRpcArgs(parseIndexQuery(new URLSearchParams({format:"index",q:"%,_)"}),a,profile,now)).p_query).toBe("%,_)");
 });
});
test("index pages find old local cases beyond national cap, classify deadlines and multiple sites, preserve tenant/cursor isolation",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
   create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
  for(const file of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);
  const insert=async(workspace:string,title:string,lat:number|null,lon:number|null,date:string|null,created:string, status="new",points:unknown=null)=>db.query(
   `insert into public.tender_cases(workspace_id,title,source,external_id,latitude,longitude,offer_deadline,created_at,status,worksite_set,location_review_status,notes)
    values($1,$2,'manual',$2,$3,$4,$5,$6,$7,$8,$9,'private detail only')`,[workspace,title,lat,lon,date,created,status,points,points?"multi_site":"pending"]);
  await db.query(`insert into public.tender_cases(workspace_id,title,source,external_id,latitude,longitude,offer_deadline,created_at)
    select $1,'Outside '||i,'bzp','outside-'||i,50.1,20.2,'2027-01-15', '2026-12-22T20:00:00Z' from generate_series(1,300) i`,[a]);
  const past="2026-12-01T10:00:00.000Z",active="2027-01-15T10:00:00Z";
  for(let i=0;i<35;i++)await insert(a,"Local "+i,52.8,17.2,active,past);
  const point=(label:string,lat:number,lon:number,simc:string)=>({label,latitude:lat,longitude:lon,accuracy_km:1,simc,registry:"GUGiK PRNG",source:"BZP"});
  const sites=[point("Wągrowiec",52.8,17.2,"0000001"),point("Inne",50.1,20.2,"0000002")];
  await insert(a,"Mixed",null,null,active,past,"observed",{completeness:"complete",expected_count:2,points:sites,unresolved:[]});
  await insert(a,"Partial",null,null,active,past,"new",{completeness:"partial",expected_count:null,points:[sites[0]],unresolved:[]});
  await insert(a,"Expired",52.8,17.2,"2026-12-20T10:00:00Z",past);
  await insert(a,"No date",52.8,17.2,null,past);
  await insert(a,"Rejected",52.8,17.2,active,past,"rejected");
  await insert(b,"OTHER TENANT",52.8,17.2,active,past);
  await db.exec("set role service_role");
  async function read(p:URLSearchParams,workspace=a){
   const q=parseIndexQuery(p,workspace,profile,now),args=indexRpcArgs(q);
   const fields=Object.keys(args),res=await db.query<{result:{tenders:Array<{id:string;title:string;created_at:string;location_bucket:string;notes?:string}>;total:number;workspaceTotal:number;mapTotal:number;locationCounts:Record<string,number>;worksiteSubsetCounts:{partial:number;multi:number};deadlineCounts:Record<string,number>;phaseCounts:Record<string,number>}}>(
    "select public.read_tender_index("+fields.map((f,i)=>f+"=>$"+(i+1)).join(",")+") result",Object.values(args));
   return {q,...res.rows[0].result};
  }
  const p=new URLSearchParams("format=index&limit=10");
  const checked=await read(p);
  expect(checked).toMatchObject({total:36,workspaceTotal:340,locationCounts:{inside:35,outside:300,mixed:1,unknown:1},deadlineCounts:{open:36,expired:1,unknown:1},phaseCounts:{new:35,observed:1,rejected:1},worksiteSubsetCounts:{partial:1,multi:1}});
  expect(checked.tenders).toHaveLength(11);
  const allBoard=await read(new URLSearchParams(kanbanQuery(KANBAN_DEFAULTS)));
  const makeBoard=(r:typeof allBoard)=>{const {q,tenders,...counts}=r,rows=tenders.slice(0,q.limit),hasMore=tenders.length>q.limit;return {tenders:rows,counts,index:{format:q.format,limit:q.limit,phase:q.phase,location:q.location,deadline:q.deadline,asOf:q.asOf,hasMore,truncated:false,nextCursor:hasMore?indexCursor(q,rows[rows.length-1]):null,radius:q.radius,order:"created_at_desc_id_desc"}};};
  const firstBoard=validateKanbanPage(makeBoard(allBoard),KANBAN_DEFAULTS);
  expect(firstBoard.counts.total).toBe(340);expect(firstBoard.tenders).toHaveLength(100);
  expect(kanbanColumns(firstBoard,"all",now.getTime()).find(c=>c.phase==="rejected")).toMatchObject({total:1,rows:[]});
  const boardIds=new Set(firstBoard.tenders.map(t=>t.id));let boardPage=firstBoard;
  while(boardPage.index.hasMore){boardPage=validateKanbanPage(makeBoard(await read(new URLSearchParams(kanbanQuery(KANBAN_DEFAULTS,boardPage.index.nextCursor)))),KANBAN_DEFAULTS,firstBoard.index.asOf);for(const t of boardPage.tenders){expect(boardIds.has(t.id)).toBe(false);expect(t.title).not.toContain("OTHER TENANT");boardIds.add(t.id);}}
  expect(boardIds.size).toBe(340);
  const rejectedBoard=validateKanbanPage(makeBoard(await read(new URLSearchParams(kanbanQuery({...KANBAN_DEFAULTS,phase:"rejected"})))),{...KANBAN_DEFAULTS,phase:"rejected"});
  expect(rejectedBoard.tenders.map(t=>t.title)).toEqual(["Rejected"]);

  const found=new Set<string>();
  let current=checked;
  while(current.tenders.length){
   const rows=current.tenders.slice(0,10);
   for(const row of rows){expect(found.has(row.id)).toBe(false);found.add(row.id);expect(row.notes).toBeUndefined();expect(row.title).toMatch(/Local|Mixed/);}
   if(current.tenders.length<=10)break;
   p.set("cursor",indexCursor(current.q,rows[rows.length-1]));
   if(found.size===10)await db.query("update public.tender_cases set updated_at='2026-12-22T21:00:00Z' where id=$1",[rows[0].id]);
   current=await read(p);
  }
  expect(found.size).toBe(36);
  expect((await read(new URLSearchParams("format=index&location=all&deadline=expired"))).tenders.map(t=>t.title)).toEqual(["Expired"]);
  expect((await read(new URLSearchParams("format=index&location=all&deadline=unknown"))).tenders.map(t=>t.title)).toEqual(["No date"]);
  expect((await read(new URLSearchParams("format=index&location=unknown"))).tenders.map(t=>t.title)).toEqual(["Partial"]);
  expect((await read(new URLSearchParams("format=index&location=mixed"))).tenders.map(t=>t.title)).toEqual(["Mixed"]);
  const partial=await read(new URLSearchParams("format=index&location=partial"));
  expect(partial).toMatchObject({total:1,mapTotal:1,tenders:[{title:"Partial",location_bucket:"unknown"}],worksiteSubsetCounts:{partial:1,multi:1}});
  expect(partial.locationCounts).not.toHaveProperty("partial");
  const multi=await read(new URLSearchParams("format=map&location=multi&limit=1"));
  expect(multi).toMatchObject({total:1,mapTotal:1,worksiteSubsetCounts:{partial:1,multi:1}});
  expect(multi.tenders.map(t=>t.title)).toEqual(["Mixed"]);
  expect((await read(new URLSearchParams("format=index&location=multi&phase=observed"))).worksiteSubsetCounts).toEqual({partial:0,multi:1});
  expect((await read(new URLSearchParams("format=index&location=partial&q=Local"))).worksiteSubsetCounts).toEqual({partial:0,multi:0});
  expect((await read(new URLSearchParams("format=index&q=%25"))).total).toBe(0);
  expect((await read(new URLSearchParams("format=map&limit=10"))).total).toBe(36);
  const allMap=await read(new URLSearchParams("format=map&location=all&limit=10"));
  expect(allMap).toMatchObject({total:337,mapTotal:337});
  expect(allMap.tenders.every(x=>["inside","mixed"].includes(x.location_bucket))).toBe(true);
  await insert(a,"No coordinates",null,null,active,past);
  await insert(a,"Partial unresolved",null,null,active,past,"new",{completeness:"partial",expected_count:null,points:[],unresolved:["nieustalone"]});
  const noPoints=await read(new URLSearchParams("format=map&location=partial"));
  expect(noPoints).toMatchObject({total:2,mapTotal:1,tenders:[{title:"Partial"}],worksiteSubsetCounts:{partial:2,multi:1}});
  const withUnknown=await read(new URLSearchParams("format=map&location=unknown"));
  expect(withUnknown).toMatchObject({total:3,mapTotal:1,tenders:[{title:"Partial"}]});
  await insert(a,"Partial multi",null,null,active,past,"new",{completeness:"partial",expected_count:2,points:[sites[0]],unresolved:["nieustalone"]});
  const overlapping=await read(new URLSearchParams("format=map&location=multi"));
  expect(overlapping).toMatchObject({total:2,mapTotal:2,worksiteSubsetCounts:{partial:3,multi:2}});
  expect(overlapping.tenders.map(t=>t.title)).toEqual(["Mixed","Partial multi"]);
  await db.query("update public.tender_cases set location_review_status='area' where workspace_id=$1 and title='Partial multi'",[a]);
  expect(await read(new URLSearchParams("format=map&location=multi"))).toMatchObject({total:1,mapTotal:1,worksiteSubsetCounts:{partial:3,multi:1}});
  expect((await read(new URLSearchParams("format=index"),b)).tenders.map(t=>t.title)).toEqual(["OTHER TENANT"]);
  // Compare single-point geography to existing JS policy, including edge cases.
  for(const [lat,lon,accuracy] of [[52.8,17.2,0],[53.168,17.199,2],[50.1,20.2,2],[52.808,17.199,100],[52.8,17.2,null]] as const){
   const sql=await db.query<{bucket:string}>("select public.tender_index_point_bucket($1,$2,$3,$4,$5,$6) bucket",[lat,lon,profile.center_lat,profile.center_lon,40,accuracy]);
   expect(sql.rows[0].bucket).toBe(tenderLocation({latitude:lat,longitude:lon,location_accuracy_km:accuracy},profile).bucket);
  }
  for(const role of ["anon","authenticated"]){await db.exec("reset role;set role "+role);await expect(read(new URLSearchParams("format=index"))).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);

import {currentQueryData} from "../components/company/tender-paged-index";
test("does not display stale selectable map pins while filtering, after an error, or when switching workspace",()=>{
 const result={key:"local:60",workspaceId:"A",data:{tenders:[{id:"old"}]}};
 expect(currentQueryData(result,"A","local:60",false)).toEqual(result.data);
 expect(currentQueryData(result,"A","local:60",true)).toBeUndefined();
 expect(currentQueryData(result,"A","unknown:60",false)).toBeUndefined();
 expect(currentQueryData(result,"B","local:60",false)).toBeUndefined();
 expect(currentQueryData(null,"A","local:60",false)).toBeUndefined();
});
