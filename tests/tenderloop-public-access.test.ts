import {expect,test} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {publicNotice,publicSelection,publicReadResult} from "../lib/tenders/public-access";
const id=(n:number)=>"20000000-0000-4000-8000-"+String(n).padStart(12,"0"),w=id(1),w2=id(2),a=id(3),b=id(4),v=id(5),t=id(6),t2=id(7),manual=id(8),t3=id(9);
const hash=(n:number)=>n.toString(16).padStart(64,"0");
const original={source:"bzp",noticeNumber:"2026/BZP 00000001/01",title:"Test – publiczne roboty",publishedAt:"2026-01-01T10:00:00.000Z",officialUrl:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2026%2FBZP%2000000001%2F01"};
const ted={source:"ted",noticeNumber:"123456-2026",title:"Test TED",publishedAt:original.publishedAt,officialUrl:"https://ted.europa.eu/pl/notice/-/detail/123456-2026"};
test("strict projection and no private fields, arbitrary dates, query URLs or duplicate record IDs",()=>{
 expect(publicNotice(original)).toEqual(original);expect(publicNotice(ted)).toEqual(ted);
 for(const x of [{...original,notes:"secret"},{...original,workspaceId:w},{...original,officialUrl:original.officialUrl+"?token=secret"},{...original,source:"manual"},{...ted,officialUrl:"https://ted.europa.eu/pl/notice/-/detail/999999-2026"},{...original,publishedAt:"unknown"}])expect(publicNotice(x)).toBeNull();
 expect(publicSelection([{id:t,record:original}])).toEqual([{id:t,record:original}]);
 expect(publicSelection([{id:t,record:original},{id:t,record:original}])).toBeNull();
 expect(publicSelection([{id:t,record:original,secret:"x"}])).toBeNull();
 expect(publicReadResult({state:"ok",records:[original],remaining:19,private:"x"})).toEqual({records:[original],remaining:19});
 expect(publicReadResult({state:"ok",records:[{...original,notes:"private"}],remaining:19})).toBeNull();
});
test("actual Postgres token issuance, all-or-none source scope, role, atomic quotas, expiry and revoke",async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
 create table public.workspace_members(workspace_id uuid,user_id uuid,role text,primary key(workspace_id,user_id));
 create table public.tender_cases(workspace_id uuid,id uuid,title text,source text,source_url text,external_id text,published_at timestamptz,revision_key text,source_revision_published_at timestamptz,notes text,primary key(workspace_id,id));
 create table public.tender_events(workspace_id uuid,tender_id uuid,kind text,actor_id uuid,detail jsonb);
 grant select on public.workspace_members,public.tender_cases,public.tender_events to service_role; grant update(role) on public.workspace_members to service_role;`);
 await db.exec(await readFile(new URL("../supabase/migrations/20261226213541_tender_public_assistant_api.sql",import.meta.url),"utf8"));
 await db.query("insert into public.workspace_members values($1,$2,'admin'),($1,$3,'viewer'),($4,$5,'owner')",[w,a,v,w2,b]);
 const add=async(ws:string,tid:string,rec:typeof original,source=true)=>{
 await db.query("insert into public.tender_cases(workspace_id,id,title,source,source_url,external_id,published_at,notes) values($1,$2,$3,$4,$5,$6,$7,'PRIVATE COSTS')",[ws,tid,rec.title,rec.source,rec.officialUrl,rec.noticeNumber,rec.publishedAt]);
 if(source)await db.query("insert into public.tender_events values($1,$2,'source_added',null,$3::jsonb)",[ws,tid,JSON.stringify({source_url:rec.officialUrl,notice_external_id:rec.noticeNumber})]);};
 await add(w,t,original);await add(w2,t2,ted);await add(w,manual,{...original,title:"Manual"},false);await add(w,t3,ted);
 await db.exec("set role service_role");
 const get=(ws:string,actor:string)=>db.query<{r:unknown}>("select public.tender_public_candidates($1,$2) r",[ws,actor]).then(q=>q.rows[0].r);
 const issue=(ws:string,actor:string,n:number,list:unknown,hours=1)=>db.query<{r:{id:string}|null}>("select public.issue_tender_public_token($1,$2,$3,$4::jsonb,$5) r",[ws,actor,hash(n),JSON.stringify(list),hours]).then(q=>q.rows[0].r);
 const read=(n:number)=>db.query<{r:unknown}>("select public.read_tender_public_token($1) r",[hash(n)]).then(q=>q.rows[0].r);
 const revoke=(ws:string,actor:string,tid:string)=>db.query<{r:boolean}>("select public.revoke_tender_public_token($1,$2,$3) r",[ws,actor,tid]).then(q=>q.rows[0].r);
 const sel=[{id:t,record:original},{id:t3,record:ted}];
 expect(await get(w,v)).toBeNull();expect(await get(w2,a)).toBeNull();
 expect(await get(w,a)).toMatchObject({records:expect.arrayContaining(sel),tokens:[],limited:false});
 expect(await issue(w,v,1,sel)).toBeNull();expect(await issue(w,a,1,[{id:t2,record:ted}])).toBeNull();
 expect(await issue(w,a,1,[{id:manual,record:{...original,title:"Manual"}}])).toBeNull();
 expect(await issue(w,a,1,[{id:t,record:{...original,title:"different"}}])).toBeNull();
 expect(await issue(w,a,1,sel,48)).toBeNull();
 expect(await issue(w,a,1,[sel[0],sel[0]])).toBeNull();
 const first=await issue(w,a,1,sel);expect(first?.id).toBeTruthy();
 expect(await read(99)).toEqual({state:"denied"});
 const reads=await Promise.all(Array.from({length:6},()=>read(1)));
 expect(reads.filter(r=>(r as {state:string}).state==="ok")).toHaveLength(5);
 expect(reads.filter(r=>(r as {state:string}).state==="limit")).toHaveLength(1);
 expect(reads[0]).toEqual({state:"ok",records:[original,ted],remaining:19});
 expect(JSON.stringify(await get(w,a))).not.toContain(hash(1));
 expect(await revoke(w2,b,first!.id)).toBe(false);expect(await revoke(w,v,first!.id)).toBe(false);
 expect(await revoke(w,a,first!.id)).toBe(true);expect(await revoke(w,a,first!.id)).toBe(true);expect(await read(1)).toEqual({state:"denied"});
 const second=await issue(w,a,2,sel);expect(second?.id).toBeTruthy();
 await db.exec("reset role");await db.query("update public.tender_cases set source_revision_published_at=now() where id=$1",[t3]);await db.exec("set role service_role");
 expect(await read(2)).toEqual({state:"denied"}); // no partial BZP export
 await db.exec("reset role");await db.query("update public.tender_cases set source_revision_published_at=null where id=$1",[t3]);await db.exec("set role service_role");
 expect(await read(2)).toEqual({state:"denied"}); // no revival after source correction
 const third=await issue(w,a,3,[sel[0]]);expect(third?.id).toBeTruthy();
 await db.query("update public.workspace_members set role='viewer' where workspace_id=$1 and user_id=$2",[w,a]);
 await db.query("update public.workspace_members set role='admin' where workspace_id=$1 and user_id=$2",[w,a]);expect(await read(3)).toEqual({state:"denied"});
 const fourth=await issue(w,a,4,[sel[0]]);expect(fourth?.id).toBeTruthy();
 await db.exec("reset role");await db.query("update public.tender_public_tokens set created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where id=$1",[fourth!.id]);await db.exec("set role service_role");expect(await read(4)).toEqual({state:"denied"});
 const fifth=await issue(w,a,5,[sel[0]]);expect(fifth?.id).toBeTruthy();
 await db.exec("reset role");await db.exec("update public.tender_public_read_budget set window_at=date_trunc('minute',now()),used=60");await db.exec("set role service_role");expect(await read(5)).toEqual({state:"limit"});
 await db.exec("reset role");await db.exec("update public.tender_public_read_budget set window_at=date_trunc('minute',now())-interval '1 minute',used=60");await db.query("update public.tender_public_tokens set used=19 where id=$1",[fifth!.id]);await db.exec("set role service_role");
 expect(await read(5)).toEqual({state:"ok",records:[original],remaining:0});expect(await read(5)).toEqual({state:"limit"});
 for(const role of ["anon","authenticated"]){await db.exec("reset role;set role "+role);await expect(db.query("select * from public.tender_public_tokens")).rejects.toMatchObject({code:"42501"});await expect(read(5)).rejects.toMatchObject({code:"42501"});await expect(get(w,a)).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},25000);
