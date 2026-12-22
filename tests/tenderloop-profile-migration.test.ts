import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect,test } from "vitest";
const workspace="10000000-0000-4000-8000-000000000001";
test("profile extension preserves the active workspace, allows wider scopes, and constrains exact choices",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
      create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261221200000_tenderloop.sql",import.meta.url),"utf8"));
    await db.query("insert into public.workspaces values ($1)",[workspace]);
    await db.query("insert into public.tender_settings(workspace_id,enabled,radius_km,sources) values ($1,true,40,array['bzp','ted'])",[workspace]);
    await db.exec(await readFile(new URL("../supabase/migrations/20261222090000_tenderloop_search_profile.sql",import.meta.url),"utf8"));
    const existing=await db.query("select enabled,radius_km::float8,sources,industries from public.tender_settings");
    expect(existing.rows[0]).toMatchObject({enabled:true,radius_km:40,sources:["bzp","ted"],industries:["construction","sanitary","electrical","small_road","hvac","telecom"]});
    await db.exec("set role service_role");
    await db.query("update public.tender_settings set radius_km=150,industries=array['hvac','general_road','design'] where workspace_id=$1",[workspace]);
    const widened=await db.query("select radius_km::float8,industries from public.tender_settings");
    expect(widened.rows[0]).toMatchObject({radius_km:150,industries:["hvac","general_road","design"]});
    await expect(db.query("update public.tender_settings set radius_km=151")).rejects.toMatchObject({code:"23514"});
    await expect(db.query("update public.tender_settings set industries=array['fake']")).rejects.toMatchObject({code:"23514"});
    await db.exec("reset role;set role authenticated");
    await expect(db.query("select industries from public.tender_settings")).rejects.toMatchObject({code:"42501"});
  }finally{await db.close();}
},20000);
