import {expect,test} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {parseCompanyEvidence,companyEvidenceStatus,parseCompanyEvidenceState,type CompanyEvidence} from "../lib/tenders/company-evidence";
const ws="10000000-0000-4000-8000-000000000001",ws2="10000000-0000-4000-8000-000000000002",u="10000000-0000-4000-8000-000000000003",u2="10000000-0000-4000-8000-000000000004";
const p:CompanyEvidence={id:ws,type:"reference",title:"Referencja robót sanitarnych",issuer:"Gmina testowa",reference:"R-01",scope:"Budowa sieci sanitarnej",issuedOn:"2026-01-02",validity:"no_expiry",validUntil:null,valueNet:100000,source:"Katalog referencji/R-01",reviewed:true,archived:false};
test("validate document metadata, date, exact schema, duplicates and review",()=>{
 expect(parseCompanyEvidence([p])).toEqual([p]);expect(parseCompanyEvidenceState({revision:0,records:[p]})).toBeNull();
 for(const x of [{...p,issuedOn:"2026-02-30"},{...p,validity:"dated",validUntil:"2025-01-01"},{...p,validity:"unlimited"},{...p,type:"person"},{...p,source:""},{...p,personalId:"123"},{...p,valueNet:-1}])expect(parseCompanyEvidence([x])).toBeNull();
 expect(parseCompanyEvidence([p,{...p,id:ws2,reference:"r-01"}])).toBeNull();
 expect(parseCompanyEvidence([p,{...p,id:ws2,archived:true}])).not.toBeNull();
 expect(companyEvidenceStatus(p,"2026-12-25")).toBe("current");
 expect(companyEvidenceStatus({...p,reviewed:false},"2026-12-25")).toBe("review");
 expect(companyEvidenceStatus({...p,validity:"unknown"},"2026-12-25")).toBe("review");
 expect(companyEvidenceStatus({...p,validity:"dated",validUntil:"2026-12-24"},"2026-12-25")).toBe("expired");
 expect(companyEvidenceStatus({...p,validity:"dated",validUntil:"2027-01-02"},"2026-12-25")).toBe("soon");
});
test("atomic workspace CAS, no deletion by omission, service-only table/function",async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;create table auth.users(id uuid primary key);create table public.workspaces(id uuid primary key);");
 await db.exec(await readFile(new URL("../supabase/migrations/20261225014000_tender_company_evidence.sql",import.meta.url),"utf8"));
 await db.query("insert into public.workspaces values($1),($2)",[ws,ws2]);await db.query("insert into auth.users values($1),($2)",[u,u2]);
 const save=(workspace:string,actor:string,rev:number,records:unknown)=>db.query<{state:unknown}>("select public.save_tender_company_evidence($1,$2,$3,$4::jsonb) state",[workspace,actor,rev,JSON.stringify(records)]);
 await db.exec("set role service_role");
 expect((await save(ws,u,0,[p])).rows[0].state).toMatchObject({revision:1,records:[p]});
 expect((await save(ws,u,0,[])).rows[0].state).toBeNull();
 expect((await save(ws,u,1,[])).rows[0].state).toBeNull();
 expect((await save(ws,u2,1,[{...p,archived:true}])).rows[0].state).toMatchObject({revision:2});
 expect((await save(ws,u,1,[p])).rows[0].state).toBeNull();
 expect((await save(ws2,u,0,[])).rows[0].state).toMatchObject({revision:1,records:[]});
 expect((await db.query("select count(*)::int as n from public.tender_company_evidence")).rows[0]).toEqual({n:2});
 await expect(save(ws,u,2,Array(61).fill(p))).rejects.toThrow();
 for(const role of ["authenticated","anon"]){await db.exec("reset role;set role "+role);await expect(db.query("select * from public.tender_company_evidence")).rejects.toMatchObject({code:"42501"});await expect(save(ws,u,2,[p])).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);
