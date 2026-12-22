import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002";
const c="10000000-0000-4000-8000-000000000003";
type Claim={state:string;run_key?:string;id?:string;status?:string;summary?:object};
test("regional claim migration reuses legacy keys, shares atomic cooldown, keeps workspace isolation and denies untrusted roles",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
      create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261221200000_tenderloop.sql",import.meta.url),"utf8"));
    const migration=await readFile(new URL("../supabase/migrations/20261222214500_tenderloop_regional_claim.sql",import.meta.url),"utf8");
    await db.exec(migration);
    await db.query("insert into public.workspaces values ($1),($2),($3)",[a,b,c]);
    const clock=await db.query<{day:string,reserved:boolean}>(`select to_char(clock_timestamp() at time zone 'Europe/Warsaw','YYYY-MM-DD') as day, (clock_timestamp() at time zone 'Europe/Warsaw')::time>=time '19:58' and (clock_timestamp() at time zone 'Europe/Warsaw')::time<time '21:00' reserved`);
    const {day,reserved}=clock.rows[0];
    const claim=async(workspace:string,province="PL30",window="recent",whichDay=day)=>(await db.query<{result:Claim}>("select public.claim_tender_regional_scan($1,$2,$3,$4::date) result",[workspace,province,window,whichDay])).rows[0].result;
    await db.exec("set role service_role");
    await db.query("insert into public.tender_scan_runs(workspace_id,run_key,status,summary) values ($1,$2,'ok','{\"created\":3}')",[a,`regional:PL30:${day}`]);
    expect(await claim(a)).toMatchObject({state:"duplicate",status:"ok",summary:{created:3},run_key:`regional:PL30:${day}`});
    expect(await claim(a,"PL30","d15-22")).toMatchObject({state:reserved?"daily_window":"provider_cooldown"});
    expect(await claim(a,"PL04","d31-40")).toMatchObject({state:reserved?"daily_window":"provider_cooldown"});
    // A normal daily/repair row participates in the same recent-run guard, not a fake regional record.
    await db.query("insert into public.tender_scan_runs(workspace_id,run_key,status) values($1,$2,'ok')",[b,`daily:${day}`]);
    expect(await claim(b,"PL30","d23-30")).toMatchObject({state:reserved?"daily_window":"provider_cooldown"});
    await db.query("update public.tender_scan_runs set created_at=clock_timestamp()-interval '3 minutes' where workspace_id=$1",[b]);
    await db.query("insert into public.tender_scan_runs(workspace_id,run_key,status) values($1,$2,'ok')",[b,`repair:${day}`]);
    expect(await claim(b,"PL30","d23-30")).toMatchObject({state:reserved?"daily_window":"provider_cooldown"});
    await db.query("update public.tender_scan_runs set created_at=clock_timestamp()-interval '3 minutes' where workspace_id in ($1,$2)",[a,b]);
    if(!reserved){
      // PGlite serializes statements on its single connection; the concurrent requested
      // claims and the same advisory lock in trigger+RPC verify the intended DB contract.
      const both=await Promise.all([claim(a,"PL30","d15-22"),claim(a,"PL04","d31-40")]);
      expect(both.map(r=>r.state).sort()).toEqual(["claimed","provider_cooldown"]);
      const winner=both[0].state==="claimed"?{p:"PL30",w:"d15-22"}:{p:"PL04",w:"d31-40"};
      expect(await claim(a,winner.p,winner.w)).toMatchObject({state:"duplicate",status:"running"});
      expect(await claim(c,"PL30","d51-60")).toMatchObject({state:"claimed",run_key:`regional:PL30:d51-60:${day}`});
      await db.query("update public.tender_scan_runs set created_at=clock_timestamp()-interval '3 minutes' where workspace_id=$1",[a]);
      expect(await claim(a,"PL30","d23-30")).toMatchObject({state:"claimed",run_key:`regional:PL30:d23-30:${day}`});
    }else{
      expect(await claim(c,"PL30","d51-60")).toMatchObject({state:"daily_window"});
    }
    await expect(claim(a,"PL30","arbitrary")).rejects.toMatchObject({code:"22023"});
    expect(await claim(a,"PL30","d51-60","2020-01-01")).toMatchObject({state:"day_mismatch"});
    const lockFns=await db.query<{name:string,body:string}>("select proname name,prosrc body from pg_proc where proname in ('lock_tender_scan_workspace','claim_tender_regional_scan')");
    expect(lockFns.rows).toHaveLength(2);for(const row of lockFns.rows)expect(row.body).toContain("tenderloop-scan-claim:");
    const rows=await db.query<{count:number}>("select count(*)::int count from public.tender_scan_runs where workspace_id=$1",[b]);expect(rows.rows[0].count).toBe(2);
    await db.exec("reset role; set role anon");await expect(claim(a)).rejects.toMatchObject({code:"42501"});
    await db.exec("reset role; set role authenticated");await expect(claim(a)).rejects.toMatchObject({code:"42501"});
    await expect(db.query("select count(*) from public.tender_scan_runs")).rejects.toMatchObject({code:"42501"});
  }finally{await db.close();}
},20000);
