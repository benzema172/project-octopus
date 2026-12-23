import {expect,test} from "vitest";
import {readFileSync} from "node:fs";
import {parsePlanPdfPages} from "../lib/tenders/plan-pdf";
import {importPlanRadar} from "../lib/tenders/plan-radar";
const fixture=(name:string)=>JSON.parse(readFileSync(new URL("./fixtures/plan-"+name+"-geometry.json",import.meta.url),"utf8"));
test("actual official Łekno PDF geometry maps two exact page 3 items",()=>{const p=parsePlanPdfPages(fixture("lekno"));expect(p).toMatchObject({ref:"2026/BZP 00025184/11/P",planYear:2026,publicationDate:"2026-12-07"});const r=importPlanRadar({...p,verified:true});expect(r.errors).toEqual([]);expect(r.records.find(x=>x.position==="1.1.18")).toMatchObject({amountNet:1054030.01,page:3,change:"added"});expect(r.records.find(x=>x.position==="1.1.19")).toMatchObject({amountNet:394801.59,page:3,change:"added"});});
test("actual Gołańcz 2026 publication of plan number originating in 2025",()=>{const p=parsePlanPdfPages(fixture("golancz"));expect(p).toMatchObject({ref:"2025/BZP 00631672/03/P",publicationDate:"2026-09-15",planYear:2026});const r=importPlanRadar({...p,verified:true});expect(r.records.find(x=>x.position==="1.1.8")).toMatchObject({amountNet:500000,page:4,title:"Budowa garażu"});});
test("wrong geometry or missing header not silently imported",()=>{const p=fixture("lekno");p[2].width=700;expect(()=>parsePlanPdfPages(p)).toThrow();p[0].items=[];expect(()=>parsePlanPdfPages(p)).toThrow();});
test("withdrawal status preserved when explicit in official update column",()=>{const p=fixture("lekno");p[2].items.find((x:{text:string;x:number})=>x.text==="dodana pozycja"&&x.x>700).text="rezygnacja z pozycji";const r=parsePlanPdfPages(p);expect(importPlanRadar({...r,verified:true}).records.find(x=>x.position==="1.1.18")?.change).toBe("withdrawn");});
