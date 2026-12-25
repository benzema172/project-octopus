import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {parseFavoriteFilters,parseFavoriteCriteria,normalizeOriginalCpv} from "../lib/tenders/saved-filters";
import {parseIndexQuery,indexCursor,advancedIndexRpcArgs,advancedIndex} from "../lib/tenders/tender-index";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",u="10000000-0000-4000-8000-000000000003",v="10000000-0000-4000-8000-000000000004",now=new Date("2026-12-25T05:00Z");
const profile={center_lat:52.808,center_lon:17.199,radius_km:60};
const f={id:a,name:"Sanitarne bez wpisanego wadium",criteria:{phase:"active",deadline:"open",location:"local",q:"",radius:60,cpv:"45231300-8",wadium:"zero"}};
test("strict saved filter criteria, canonical CPV and cursor binding",()=>{
 expect(parseFavoriteFilters([f])?.[0].criteria.cpv).toBe("45231300");expect(parseFavoriteFilters([f,{...f,id:b,name:" SANITARNE BEZ WPISANEGO WADIUM " }])).toBeNull();
 for(const patch of [{cpv:"45%"},{cpv:"4"},{wadium:"fake"},{radius:151},{phase:"fake"},{location:"fake"},{q:"x\n"}])expect(parseFavoriteCriteria({...f.criteria,...patch})).toBeNull();
 expect(normalizeOriginalCpv(["45231300-8","45231300","45310000-3"])).toEqual(["45231300","45310000"]);
 expect(normalizeOriginalCpv(["45231300","fake"])).toBeNull();
 const q=parseIndexQuery(new URLSearchParams("format=index&cpv=45&wadium=zero"),a,profile,now),cursor=indexCursor(q,{id:a,created_at:"2026-12-24T05:00:00Z"});expect(advancedIndex(q)).toBe(true);
 expect(()=>parseIndexQuery(new URLSearchParams({format:"index",cpv:"46",wadium:"zero",cursor}),a,profile,now)).toThrow();
 expect(()=>parseIndexQuery(new URLSearchParams({format:"index",cpv:"45",wadium:"positive",cursor}),a,profile,now)).toThrow();
});
test("database filters whole index/map, unknown distinct, scoped CAS and RLS",async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;create table auth.users(id uuid primary key);create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
 for(const file of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql","20261222223000_tenderloop_deadline_agenda.sql","20261223131000_tenderloop_search_intent.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 // The source-revision column is created by V61 in the full migration gate.
 await db.exec("alter table public.tender_cases add column source_revision_published_at timestamptz");
 await db.exec(await readFile(new URL("../supabase/migrations/20261225064000_tender_favorite_filters.sql",import.meta.url),"utf8"));
 await db.query("insert into public.workspaces values($1),($2)",[a,b]);await db.query("insert into auth.users values($1),($2)",[u,v]);
 async function add(ws:string,name:string,cpv:string[]|null,wadium:number|null,rev:string|null=null){return (await db.query<{id:string}>("insert into public.tender_cases(workspace_id,title,source,external_id,latitude,longitude,offer_deadline,created_at,original_cpv_codes,wadium,source_revision_published_at) values($1,$2,'bzp',$2,52.8,17.2,'2027-01-02','2026-12-01',$3,$4,$5) returning id",[ws,name,cpv,wadium,rev])).rows[0].id;}
 const zero=await add(a,"Zero",["45231300"],0),zero2=await add(a,"Zero 2",["45231300"],0),positive=await add(a,"Positive",["45231300"],50),none=await add(a,"Unknown",null,null),revision=await add(a,"Revision",["45231300"],0,"2026-12-21"),other=await add(b,"Other",["45231300"],0);
 await expect(add(a,"Invalid",["bad"],0)).rejects.toMatchObject({code:"23514"});
 await db.exec("set role service_role");
 async function read(params:URLSearchParams){const q=parseIndexQuery(params,a,profile,now),args=advancedIndexRpcArgs(q);return {q,...(await db.query<{r:{total:number;workspaceTotal:number;mapTotal:number;tenders:{id:string;created_at:string}[];deadlineCounts:Record<string,number>}}>("select public.read_tender_index_filtered("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") r",Object.values(args))).rows[0].r};}
 const p=new URLSearchParams("format=index&cpv=45&wadium=zero&limit=1"),first=await read(p);
 expect(first.total).toBe(2);expect(first.workspaceTotal).toBe(5);expect(first.deadlineCounts.open).toBe(2);expect(first.tenders.map(r=>r.id).sort()).toEqual([zero,zero2].sort());
 p.set("cursor",indexCursor(first.q,first.tenders[0]));expect((await read(p)).tenders.map(r=>r.id)).toEqual([first.tenders[1].id]);
 const map=await read(new URLSearchParams("format=map&cpv=45&wadium=positive"));expect(map.mapTotal).toBe(1);expect(map.tenders[0].id).toBe(positive);
 expect((await read(new URLSearchParams("format=index&cpv=unknown"))).tenders.map(r=>r.id).sort()).toEqual([none,revision].sort());
 expect((await read(new URLSearchParams("format=index&wadium=unknown"))).tenders.map(r=>r.id)).toEqual([none]);
 expect(first.tenders.some(r=>r.id===other)).toBe(false);
 async function save(ws:string,user:string,rev:number){return (await db.query<{r:unknown}>("select public.save_tender_favorite_filters($1,$2,$3,$4::jsonb) r",[ws,user,rev,JSON.stringify([f])])).rows[0].r;}
 expect(await save(a,u,0)).toMatchObject({revision:1});expect(await save(a,u,0)).toBeNull();expect(await save(a,v,0)).toMatchObject({revision:1});expect(await save(b,u,0)).toMatchObject({revision:1});
 await db.exec("reset role;set role authenticated");await expect(db.query("select * from public.tender_favorite_filters")).rejects.toMatchObject({code:"42501"});await expect(save(a,u,1)).rejects.toMatchObject({code:"42501"});await expect(read(new URLSearchParams("format=index&cpv=45"))).rejects.toMatchObject({code:"42501"});
 }finally{await db.close();}
},20000);
