import {expect,test} from "vitest";
import {qualityHistory,profileQuality,parseQualityReasons,type QualityCase} from "../lib/tenders/profile-quality";
import {emptyProfileRules} from "../lib/tenders/cpv-profile-rules";
import type {PersonalProfile} from "../lib/tenders/personal-profiles";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const now=new Date("2026-12-25T10:00:00Z");
const c=(n:number,status:string,title="Budowa sieci kanalizacji Łekno",codes:unknown=["45232400"]):QualityCase=>({id:id(n),title,status,source:"bzp",source_revision_published_at:null,original_cpv_codes:codes});
const e=(n:number,caseN:number,to:string,at="2026-12-24T10:00:00Z",from="new")=>({id:id(n),tender_id:id(caseN),created_at:at,from_status:from,to_status:to});
test("only latest actual corroborated own decision; no inferred current statuses or ambiguous transitions",()=>{
 const r=qualityHistory([c(1,"formal"),c(2,"rejected"),c(3,"observed"),c(4,"formal"),c(5,"formal"),c(6,"rejected")],[e(11,1,"formal"),e(12,2,"rejected"),e(13,2,"formal","2026-12-23T10:00Z"),e(14,3,"formal"),e(15,4,"formal"),e(16,4,"rejected"),e(17,5,"formal","2026-12-26T00:00Z"),e(18,6,"rejected","2026-12-24T10:00Z","submitted")],now);
 expect(r.rows.map(x=>[x.id,x.kind])).toEqual([[id(2),"rejected"],[id(1),"accepted"]]);expect(r.omitted).toBe(4);
});
test("current profile recomputation: unknown CPV, independent rule counts, explicit reasons only",()=>{
 const rows=[c(1,"formal"),c(2,"rejected"),c(3,"formal",undefined,null),c(4,"formal","Budowa sieci kanalizacji bez montażu",["45232400"]),c(5,"rejected","Remont dachu",["45261000"])];
 const h=qualityHistory(rows,rows.map((r,i)=>e(i+11,i+1,r.status)),now);
 const p:PersonalProfile={id:id(50),name:"Sieci",industries:["sanitary"],keywords:["Łekno"],rules:{...emptyProfileRules,groups:[{label:"Kanalizacja",codes:["452324"]}],excludeKeywords:["bez montażu"]}};
 const x=profileQuality(p,h,parseQualityReasons({[id(11)]:"scope",[id(12)]:"price",invalid:"scope",[id(13)]:"bad"}));
 expect(x.total).toMatchObject({accepted:1,rejected:1,unknown:1,excluded:1,outside:1,reasons:{scope:1,price:1}});
 expect(x.metrics.find(m=>m.key==="group:0")).toMatchObject({accepted:2,rejected:1,unknown:1,outside:1,reasons:{scope:1,price:1,unrecorded:1}});
 expect(x.metrics.find(m=>m.key==="exclude-phrase:0")).toMatchObject({accepted:1,rejected:0});
 expect(profileQuality({...p,keywords:["Nieznane"]},h).total).toMatchObject({accepted:0,rejected:0,unknown:0,excluded:1,outside:4});
});
test("legacy title matching respects same semantics as ordinary preview; changed-source CPV not confirmed",()=>{
 const h=qualityHistory([{...c(1,"formal"),source_revision_published_at:"2026-12-24T00:00Z"}], [e(11,1,"formal")], now);
 expect(h.rows[0].codes).toBeNull();
 expect(profileQuality({id:id(50),name:"Sieci",industries:["sanitary"],keywords:["kanalizac"]},h).total).toMatchObject({accepted:1,reasons:{unrecorded:1}});
});
test("bounded tied boundary not used as conclusive history",()=>{
 const events=Array.from({length:201},(_,i)=>e(i+1000,i+1,"formal"));
 const h=qualityHistory(events.map((_,i)=>c(i+1,"formal")),events,now);
 expect(h).toMatchObject({truncated:true,events:200,omitted:200,rows:[]});
});
