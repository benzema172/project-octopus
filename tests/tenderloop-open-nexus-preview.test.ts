import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",missing="10000000-0000-4000-8000-000000000003";
const official=(id:string)=>`https://platformazakupowa.pl/transakcja/${id}`;
const caseA="20000000-0000-4000-8000-000000000001",caseB="20000000-0000-4000-8000-000000000002",caseOther="20000000-0000-4000-8000-000000000003";
type Preview={state:string;sourceAttribution:string;industryCheck:string;limit:number;profile:{radiusKm:number;areaLabel:string}|null;counts:{active:number;inside:number;borderline:number;outside:number;unknown:number;totalLocal:number};truncated:boolean;candidates:{external_id:string;title:string;location_bucket:string;distance_km:number;existing_match_count:number;existing_cases:{id:string;title:string;status:string}[]}[]};
test("service-only local public cache preview: latest identity, actual range, expired exclusion, exact workspace URL matching, max100",async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
 create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
 for(const name of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261223001000_tenderloop_open_nexus_cache.sql","20261223002500_tenderloop_open_nexus_preview.sql"])await db.exec(await readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),"utf8"));
 await db.query("insert into public.workspaces values($1),($2),($3)",[a,b,missing]);
 await db.query("insert into public.tender_settings(workspace_id,radius_km,center_lat,center_lon,area_label) values($1,40,52.808,17.199,'Wągrowiec'),($2,10,53.808,17.199,'Inna miejscowość')",[a,b]);
 await db.exec(`insert into public.tender_open_nexus_capture_hours(window_start) select date_trunc('hour',clock_timestamp(),'UTC')-h*interval '1 hour' from unnest(array[1,2,360]) h;`);
 const add=async(id:string,h:number,lat:number|null,accuracy:number|null,days:number,title="Original title",complex=false)=>{await db.query(`insert into public.tender_open_nexus_public_notices(window_start,external_id,source_url,title,buyer,procedure_start_at,offer_deadline,observed_at,work_location,latitude,longitude,location_accuracy_km,location_review_status,location_review_source,location_simc,has_complex_worksites)
 values(date_trunc('hour',clock_timestamp(),'UTC')-$2*interval '1 hour',$1,$3,$4,'Nabywca publiczny',clock_timestamp()-interval '10 days',clock_timestamp()+$5*interval '1 day',clock_timestamp()-interval '10 seconds',case when $6::double precision is null then null else 'Punkt miejscowości' end,$6,case when $6::double precision is null then null else 17.199 end,$7,case when $6::double precision is null then 'missing' else 'located' end,case when $6::double precision is null then null else 'tytuł ogłoszenia' end,case when $6::double precision is null then null else '1234567' end,$8)`,[id,h,official(id),title,days,lat,accuracy,complex]);};
 await add("1",2,52.808,5,4,"Older title");await add("1",1,52.808,5,4,"Latest title");
 await add("2",1,53.108,10,3,"Borderline");await add("3",1,53.808,5,4,"Outside A local B");await add("4",1,null,null,2,"Unknown");await add("5",2,52.808,5,4,"Was open");await add("5",1,52.808,5,-1,"Now closed");await add("6",360,52.808,5,10,"Expired cache");await add("7",1,null,null,6,"Multi unknown",true);
 await db.query(`insert into public.tender_cases(id,workspace_id,title,source,external_id,source_url,procedure_url,status) values($1,$2,'A exact both','bzp','one',$3,$3,'formal'),($4,$2,'A exact procedure','ted','two',null,$3,'observed'),($5,$6,'B private exact','bzp','one',$3,null,'detailed')`,[caseA,a,official("1"),caseB,caseOther,b]);
 await db.query("insert into public.tender_cases(workspace_id,title,source,external_id,source_url) values($1,'Borderline','bzp','lookalike',$2),($1,'Latest title','bzp','same-title',null)",[a,official("2")+"?tracking=1"]);
 await db.exec("set role service_role");
 const query=async(workspace:string,limit=100)=>(await db.query<{r:Preview}>("select public.read_tender_open_nexus_candidates($1,$2) r",[workspace,limit])).rows[0].r;
 const p=await query(a);expect(p.state).toBe("ok");expect(p.industryCheck).toBe("not_verified");expect(p.profile).toEqual({radiusKm:40,areaLabel:"Wągrowiec"});expect(p.sourceAttribution).toContain("platformazakupowa.pl");expect(p.counts).toEqual({active:5,inside:1,borderline:1,outside:1,unknown:2,totalLocal:2});expect(p.candidates.map(c=>[c.external_id,c.title,c.location_bucket])).toEqual([["1","Latest title","inside"],["2","Borderline","borderline"]]);
 expect(p.candidates[0]).toMatchObject({distance_km:0,existing_match_count:2,existing_cases:[{id:caseA,title:"A exact both",status:"formal"},{id:caseB,title:"A exact procedure",status:"observed"}]});expect(p.candidates[1]).toMatchObject({existing_match_count:0,existing_cases:[]});expect(JSON.stringify(p)).not.toContain("B private exact");
 expect((await query(b)).candidates.map(c=>c.external_id)).toEqual(["3"]);expect(await query(missing)).toMatchObject({state:"profile_missing",profile:null,candidates:[],counts:{active:0,totalLocal:0}});
 expect(await query(a,1)).toMatchObject({truncated:true,limit:1,counts:{totalLocal:2}});
 await db.exec("reset role");
 await db.exec(`insert into public.tender_open_nexus_public_notices(window_start,external_id,source_url,title,buyer,procedure_start_at,offer_deadline,observed_at,work_location,latitude,longitude,location_accuracy_km,location_review_status,location_review_source,location_simc) select date_trunc('hour',clock_timestamp(),'UTC')-interval '1 hour',g::text,'https://platformazakupowa.pl/transakcja/'||g,'Public '||g,'Buyer',clock_timestamp()-interval '1 day',clock_timestamp()+interval '2 days',clock_timestamp()-interval '1 second','Wągrowiec',52.808,17.199,5,'located','tytuł ogłoszenia','1234567' from generate_series(1000,1110) g`);
 await db.exec("set role service_role");const big=await query(a,500);expect(big.limit).toBe(100);expect(big.candidates).toHaveLength(100);expect(big.counts.totalLocal).toBe(113);expect(big.truncated).toBe(true);
 expect((await db.query<{count:number}>("select count(*)::int count from public.tender_cases")).rows[0].count).toBe(5);
 for(const role of ["anon","authenticated"]){await db.exec(`reset role;set role ${role}`);await expect(query(a)).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);
