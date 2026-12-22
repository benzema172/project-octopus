import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
const ws="10000000-0000-4000-8000-000000000001";
test("additive value migration preserves old rows, constraints and private RLS/grants",async()=>{
  const db=new PGlite();try{
    await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at:=now();return new;end$$;`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261221200000_tenderloop.sql",import.meta.url),"utf8"));
    await db.query("insert into public.workspaces values ($1)",[ws]);
    await db.query("insert into public.tender_settings(workspace_id,radius_km,area_label) values($1,80,'test')",[ws]);
    await db.query("insert into public.tender_cases(workspace_id,title,source,external_id,status,wadium) values($1,'test','manual','1','formal',3000)",[ws]);
    await db.exec(await readFile(new URL("../supabase/migrations/20261222210000_tenderloop_value.sql",import.meta.url),"utf8"));
    const row=(await db.query("select status,wadium,value_pln,value_basis from public.tender_cases")).rows[0];
    expect(row).toMatchObject({status:"formal",value_pln:null,value_basis:null});
    const setting=(await db.query("select radius_km,value_low_max_pln,value_mid_max_pln from public.tender_settings")).rows[0] as Record<string,unknown>;
    expect(Number(setting.radius_km)).toBe(80);expect(Number(setting.value_low_max_pln)).toBe(500000);expect(Number(setting.value_mid_max_pln)).toBe(2000000);
    const privileges=await db.query("select relname,relrowsecurity,has_table_privilege('authenticated','public.'||relname,'SELECT') as auth_read,has_table_privilege('anon','public.'||relname,'SELECT') as anon_read,has_table_privilege('service_role','public.'||relname,'UPDATE') as service_write from pg_class where relname in ('tender_settings','tender_cases')");
    expect(privileges.rows).toHaveLength(2);for(const r of privileges.rows)expect(r).toMatchObject({relrowsecurity:true,auth_read:false,anon_read:false,service_write:true});
    await db.exec("set role service_role");
    await expect(db.exec("update public.tender_cases set value_pln=40000")).rejects.toThrow();
    await expect(db.exec("update public.tender_settings set value_low_max_pln=3000000")).rejects.toThrow();
    await db.exec("update public.tender_cases set value_pln=40000,value_basis='net',value_kind='official_estimate',value_source_url='https://example.test/notice',value_evidence='pkt 4',value_recorded_at=now()");
    await expect(db.exec("update public.tender_cases set value_basis=null")).rejects.toThrow();
    await expect(db.exec("update public.tender_cases set value_kind='buyer_budget'")).rejects.toThrow();
    await db.exec("update public.tender_cases set value_pln=null,value_basis=null,value_kind=null,value_source_url=null,value_evidence=null,value_recorded_at=null");
  }finally{await db.close();}
},30000);
