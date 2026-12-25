import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {parseExclusionQuery,parseExclusionState,emptyExclusions,normalizeExclusionPhrase,exclusionReason,addExclusionHistory,toExclusionQuery} from "../lib/tenders/exclusions";
import {parseIndexQuery,indexCursor,excludedIndexRpcArgs} from "../lib/tenders/tender-index";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",now=new Date("2026-12-25T06:00Z");
const profile={center_lat:52.808,center_lon:17.199,radius_km:60};
const rules={mode:"visible",phrases:["bez montazu"],ids:[],exceptions:[]} as const;
test("bounded user-owned rules and history, no raw regex or ambiguous omission; reasons stay local",()=>{
 expect(normalizeExclusionPhrase("BEZ MONTAŻU!")).toBe("bez montazu");
 expect(parseExclusionQuery({...rules,phrases:[".*"]})).toBeNull();
 expect(parseExclusionQuery({...rules,ids:["bad"]})).toBeNull();
 expect(parseExclusionQuery({...rules,mode:"all"})).toBeNull();
 const s=addExclusionHistory({...emptyExclusions(),rules:[{phrase:"bez montazu",reason:"Tylko roboty"}]},"Dodano");
 expect(parseExclusionState(s)).toEqual(s);
 expect(exclusionReason(s,"phrase:bez montazu")).toBe("Tylko roboty");
 expect(JSON.stringify(toExclusionQuery(s,"visible"))).not.toContain("Tylko roboty");
 const q=parseIndexQuery(new URLSearchParams({exclusions:JSON.stringify(rules)}),a,profile,now);
 const cursor=indexCursor(q,{id:a,created_at:"2026-12-24T05:00:00Z"});
 expect(()=>parseIndexQuery(new URLSearchParams({exclusions:JSON.stringify({...rules,mode:"hidden"}),cursor}),a,profile,now)).toThrow();
 expect(()=>parseIndexQuery(new URLSearchParams({exclusions:"[]"}),a,profile,now)).toThrow();
});
test("whole-index exclusion read: explicit phrases, choices, exceptions, protected cases, workspace and permissions",async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;create table auth.users(id uuid primary key);create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
 for(const file of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql","20261222223000_tenderloop_deadline_agenda.sql","20261223131000_tenderloop_search_intent.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 await db.exec("alter table public.tender_cases add column source_revision_published_at timestamptz");
 for(const file of ["20261225064000_tender_favorite_filters.sql","20261225074000_tender_excluded_index.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 await db.query("insert into public.workspaces values($1),($2)",[a,b]);
 async function add(ws:string,name:string,status="new"){return (await db.query<{id:string}>("insert into public.tender_cases(workspace_id,title,source,external_id,status,latitude,longitude,offer_deadline,created_at) values($1,$2,'bzp',$2,$3,52.8,17.2,'2027-01-02','2026-12-01') returning id",[ws,name,status])).rows[0].id;}
 const hidden=await add(a,"Dostawa BEZ MONTAŻU"),hidden2=await add(a,"Dostawa rur bez montażu"),combined=await add(a,"Dostawa i montaż"),observed=await add(a,"Obserwowane bez montażu","observed"),accepted=await add(a,"Analiza bez montażu","formal"),manual=await add(a,"Inne"),other=await add(b,"Inny bez montażu");
 await db.exec("set role service_role");
 const r={...rules,ids:[manual,accepted],exceptions:[hidden2]};
 async function read(rule:unknown,format="index",limit="1",cursor?:string){const p=new URLSearchParams({format,limit,exclusions:JSON.stringify(rule)});if(cursor)p.set("cursor",cursor);const q=parseIndexQuery(p,a,profile,now),args=excludedIndexRpcArgs(q);return {q,...(await db.query<{r:{total:number;workspaceTotal:number;mapTotal:number;excludedTotal:number;tenders:{id:string;created_at:string;exclusion_reason:string|null;status:string}[]}}>("select public.read_tender_index_excluded("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") r",Object.values(args).map((v,i)=>Object.keys(args)[i]==="p_exclusions"?JSON.stringify(v):v))).rows[0].r};}
 const visible=await read(r,"map","250");expect(visible.total).toBe(4);expect(visible.excludedTotal).toBe(2);expect(visible.workspaceTotal).toBe(6);expect(visible.tenders.map(x=>x.id).sort()).toEqual([hidden2,combined,observed,accepted].sort());
 const first=await read({...r,mode:"hidden"});expect(first.total).toBe(2);expect(first.tenders).toHaveLength(2);expect(first.tenders.map(x=>x.id).sort()).toEqual([hidden,manual].sort());expect(first.tenders.find(x=>x.id===hidden)?.exclusion_reason).toBe("phrase:bez montazu");
 expect((await read({...r,mode:"hidden"},"index","1",indexCursor(first.q,first.tenders[0]))).tenders[0].id).toBe(first.tenders[1].id);
 expect((await read({...r,exceptions:[hidden,hidden2]},"map","250")).total).toBe(5);
 expect(first.tenders.some(x=>x.id===other||x.status!=="new")).toBe(false);
 await db.exec("reset role;set role authenticated");await expect(read(r)).rejects.toMatchObject({code:"42501"});
 }finally{await db.close();}
},20000);
