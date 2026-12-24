import {expect,test} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {parsePersonalProfiles,personalProfileMatches,parsePersonalProfileState} from "../lib/tenders/personal-profiles";
const ws="10000000-0000-4000-8000-000000000001",ws2="10000000-0000-4000-8000-000000000002",u="10000000-0000-4000-8000-000000000003",u2="10000000-0000-4000-8000-000000000004";
const p=[{id:ws,name:"Sanitarne",industries:["sanitary"],keywords:["Łekno"]},{id:ws2,name:"Budowlane",industries:["construction"],keywords:[]}];
test("validate profiles strictly without silent truncation, duplicate IDs, folded names, keyword ambiguity or unauthorized keys",()=>{
 expect(parsePersonalProfiles(p)).toEqual(p);
 expect(parsePersonalProfiles([{...p[0],industries:[]}])).toBeNull();
 expect(parsePersonalProfiles([{...p[0],keywords:["Łekno","lekno"]}])).toBeNull();
 expect(parsePersonalProfiles([p[0],{...p[1],name:"sanitarne"}])).toBeNull();
 expect(parsePersonalProfiles([p[0],{...p[1],id:p[0].id}])).toBeNull();
 expect(parsePersonalProfiles([{...p[0],url:"https://bad"}])).toBeNull();
 expect(parsePersonalProfiles(Array(9).fill(p[0]))).toBeNull();
 expect(parsePersonalProfileState({revision:0,profiles:[]})).toEqual({revision:0,profiles:[]});
});
test("match profiles independently from one scoped set and distinguish title evidence",()=>{
 const now=new Date("2026-12-24T20:00Z");
 const rows=[{id:u,title:"Budowa sieci kanalizacji w Łekno",work_location:"Łekno",status:"new",offer_deadline:"2027-01-05T08:00:00Z",location_bucket:"inside"},{id:u2,title:"Remont dachu szkoły w Łekno",work_location:"Łekno",status:"observed",offer_deadline:"2027-01-05T08:00:00Z",location_bucket:"borderline"}];
 const result=personalProfileMatches(parsePersonalProfiles(p)!,rows,now);
 expect(result.checked).toBe(2);expect(result.matches.map(x=>[x.id,x.matches.map(m=>m.id)])).toEqual([[ws,[u]],[ws2,[u2]]]);
 expect(()=>personalProfileMatches(parsePersonalProfiles(p)!,[{...rows[0],location_bucket:"outside"}],now)).toThrow();
 expect(()=>personalProfileMatches(parsePersonalProfiles(p)!,[{...rows[0],offer_deadline:"2026-12-24T19:00:00Z"}],now)).toThrow();
 expect(()=>personalProfileMatches(parsePersonalProfiles(p)!,[rows[0],rows[0]],now)).toThrow();
});
test("private per-user/workspace profile revision is atomic, RLS protected, scanner untouched",async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;create table auth.users(id uuid primary key);create table public.workspaces(id uuid primary key);");
 await db.exec(await readFile(new URL("../supabase/migrations/20261224204000_tender_personal_profiles.sql",import.meta.url),"utf8"));
 await db.query("insert into public.workspaces values($1),($2)",[ws,ws2]);await db.query("insert into auth.users values($1),($2)",[u,u2]);
 const save=(workspace:string,actor:string,revision:number,data:unknown)=>db.query<{state:unknown}>("select public.save_tender_personal_profiles($1,$2,$3,$4::jsonb) state",[workspace,actor,revision,JSON.stringify(data)]);
 await db.exec("set role service_role");
 expect((await save(ws,u,0,p)).rows[0].state).toMatchObject({revision:1,profiles:p});
 expect((await save(ws,u,0,[])).rows[0].state).toBeNull();
 expect((await save(ws,u,1,[p[0]])).rows[0].state).toMatchObject({revision:2,profiles:[p[0]]});
 expect((await save(ws,u,1,[])).rows[0].state).toBeNull();
 expect((await save(ws,u2,0,[p[1]])).rows[0].state).toMatchObject({revision:1});
 expect((await save(ws2,u,0,[])).rows[0].state).toMatchObject({revision:1});
 expect((await db.query("select count(*)::int as n from public.tender_personal_profiles")).rows[0]).toEqual({n:3});
 await expect(save(ws,u,2,Array(9).fill(p[0]))).rejects.toThrow();
 await db.exec("reset role;set role authenticated");
 await expect(db.query("select * from public.tender_personal_profiles")).rejects.toMatchObject({code:"42501"});
 await expect(save(ws,u,2,[])).rejects.toMatchObject({code:"42501"});
 await db.exec("reset role;set role anon");
 await expect(db.query("select * from public.tender_personal_profiles")).rejects.toMatchObject({code:"42501"});
 }finally{await db.close();}
},20000);
