import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
const a="00000000-0000-4000-8000-000000000001",b="00000000-0000-4000-8000-000000000002";
test("deferred view retains bounded page and exact status counts, does not expose raw queue data or another workspace",async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
 for(const name of ["20261221200000_tenderloop.sql","20261222224500_tenderloop_deferred_discovery.sql","20261222233000_tenderloop_deferred_read.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
 await db.query("insert into public.workspaces values($1),($2)",[a,b]);await db.exec("set role service_role");
 await db.query(`insert into public.tender_deferred_discovery(workspace_id,source,external_id,offer_deadline,notice,first_seen_at,next_at,attempts,revision_conflict)
 select $1,'bzp','2026/BZP '||lpad(i::text,8,'0')||'/01',case when i=1 then now()-interval '1 day' else now()+interval '1 day' end,
 jsonb_build_object('source','bzp','external_id','2026/BZP '||lpad(i::text,8,'0')||'/01','title','test '||i,'source_url',case when i=2 then 'https://other.invalid' else 'https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/10000000-0000-4000-8000-000000000011' end,'buyer','HIDDEN','work_location','Wągrowiec'),now()-interval '1 hour',case when i<5 then now()-interval '1 minute' else now()+interval '1 hour' end,case when i=3 then 6 else 0 end,i=4
 from generate_series(1,30) i`,[a]);
 await db.query(`insert into public.tender_deferred_discovery(workspace_id,source,external_id,offer_deadline,notice) values($1,'ted','1-2026',now()+interval '1 day','{"source":"ted","external_id":"1-2026","title":"OTHER TENANT"}')`,[b]);
 const read=async(w:string,filter:string,page:number)=>(await db.query<{r:{items:Array<Record<string,unknown>>;total:number;workspaceTotal:number;counts:Record<string,number>;page:number;pageSize:number}}>("select public.read_tender_deferred_review($1,$2,$3) r",[w,filter,page])).rows[0].r;
 const first=await read(a,"all",0);expect(first).toMatchObject({total:30,workspaceTotal:30,counts:{expired:1,due:1,manual:2,waiting:26},page:0,pageSize:25});expect(first.items).toHaveLength(25);expect(first.items[1].source_url).toBeNull();expect(first.items[0].source_url).toContain("/notice-details/id/");expect(first.items.every(x=>!Object.hasOwn(x,"buyer")&&!Object.hasOwn(x,"notice"))).toBe(true);
 expect((await read(a,"all",1)).items).toHaveLength(5);expect((await read(a,"manual",0)).total).toBe(2);expect((await read(b,"all",0)).items[0].title).toBe("OTHER TENANT");
 for(const role of ["anon","authenticated"]){await db.exec("reset role;set role "+role);await expect(read(a,"all",0)).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);
