import {expect,test} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {parseDiscussion,parseDiscussionCursor,projectDiscussion} from "../lib/tenders/discussions";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),w=id(1),w2=id(2),t=id(3),t2=id(4),a=id(5),b=id(6),c=id(7),r=id(8),r2=id(9),r3=id(10);
const entry={id:r,visibility:"team",kind:"decision",parentId:null,body:"Uzgodniono zakres.",mentions:[b]};
test("strict input, private scope, no hidden acknowledgements",()=>{
 expect(parseDiscussion(entry,a)).toEqual(entry);
 for(const x of [{...entry,visibility:"private"},{...entry,mentions:[b,b]},{...entry,mentions:[a]},{...entry,parentId:r},{...entry,authorId:b},{...entry,body:" "},{...entry,body:"x".repeat(2001)}])expect(parseDiscussion(x,a)).toBeNull();
 const raw={id:r,tender_id:t,author_id:a,scope_key:"team",parent_id:null,kind:"decision",body:"Uzgodniono.",mentions:[b],acknowledged_by:[b],created_at:"2026-12-26T08:00:00.123456+00:00"};
 expect(projectDiscussion(raw,b,"team")).toMatchObject({mentioned:true,acknowledged:true,mine:false});expect(projectDiscussion(raw,c,"team")).toMatchObject({mentioned:false,acknowledged:false});
 expect(projectDiscussion({...raw,scope_key:a,mentions:[],acknowledged_by:[]},b,a)).toBeNull();
 expect(projectDiscussion({...raw,scope_key:a,mentions:[],acknowledged_by:[]},a,a)).not.toBeNull();
 expect(parseDiscussionCursor(raw.created_at,r)).toEqual({at:raw.created_at,id:r});expect(parseDiscussionCursor("x,or(foo)",r)).toBeNull();
});
test("actual Postgres migration: scoped parents, private prohibition, own idempotent mention ack and unavailable direct grants",async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.tender_cases(workspace_id uuid,id uuid,primary key(workspace_id,id));");
 await db.exec(await readFile(new URL("../supabase/migrations/20261226073500_tender_discussions.sql",import.meta.url),"utf8"));
 await db.query("insert into public.tender_cases values($1,$2),($3,$4)",[w,t,w2,t2]);
 await db.exec("set role service_role");
 const add=(note:string,workspace:string,tender:string,author:string,scope:string,parent:string|null,mentions:string[])=>db.query("insert into public.tender_discussions(id,workspace_id,tender_id,author_id,scope_key,parent_id,kind,body,mentions) values($1,$2,$3,$4,$5,$6,'comment','Test',$7::uuid[])",[note,workspace,tender,author,scope,parent,mentions]);
 await add(r,w,t,a,"team",null,[b,c]);await add(r2,w,t,b,"team",r,[]);await add(r3,w,t,a,a,null,[]);
 await expect(db.query("update public.tender_discussions set body='changed' where id=$1",[r])).rejects.toMatchObject({code:"42501"});
 await expect(add(id(11),w2,t2,b,"team",r,[])).rejects.toMatchObject({code:"23503"});
 await expect(add(id(12),w,t,a,a,r,[])).rejects.toMatchObject({code:"23503"});
 await expect(add(id(13),w,t,b,a,r3,[])).rejects.toMatchObject({code:"23514"});
 await expect(add(id(14),w,t,a,a,null,[b])).rejects.toMatchObject({code:"23514"});
 const ack=(workspace:string,note:string,actor:string)=>db.query<{ok:boolean}>("select public.ack_tender_discussion($1,$2,$3) ok",[workspace,note,actor]);
 expect((await ack(w2,r,b)).rows[0].ok).toBe(false);expect((await ack(w,r,a)).rows[0].ok).toBe(false);expect((await ack(w,r3,a)).rows[0].ok).toBe(false);
 expect((await ack(w,r,b)).rows[0].ok).toBe(true);expect((await ack(w,r,b)).rows[0].ok).toBe(true);expect((await ack(w,r,c)).rows[0].ok).toBe(true);
 expect((await db.query("select cardinality(acknowledged_by) n from public.tender_discussions where id=$1",[r])).rows[0]).toEqual({n:2});
 for(const role of ["anon","authenticated"]){await db.exec("reset role;set role "+role);await expect(db.query("select * from public.tender_discussions")).rejects.toMatchObject({code:"42501"});await expect(ack(w,r,b)).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);
