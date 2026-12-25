import {expect,test} from "vitest";
import {rateSimilarity,findRatePreviews,RATE_PREVIEW_CASE_LIMIT} from "../lib/tenders/rate-preview";
const base={id:"r",label:"Ułożenie kostki brukowej 8 cm",unit:"m2",quantity:20,source:"boq",applies_to:["boq","full"],pricing_state:"confirmed",price_reference:"Kosztorys 2026",reference:"P-1",material:100,labor_hours:1,equipment:10,transport:5,disposal:2,other:3};
const make=(id:string,rows:unknown[],revision=2)=>({id,title:"Test historyczny "+id,revisions:[{revision,created_at:"2026-12-01T10:00:00Z",rows,labor_rate:30}]});
const now=new Date("2026-12-25T13:00:00Z");
test("conservative Polish wording and equivalent units, no incompatible technology/specification",()=>{
 expect(rateSimilarity("Ułożenie kostki brukowej 8 cm","m²","Ułożenie kostki brukowej 8 cm","m^2")?.kind).toBe("exact");
 expect(rateSimilarity("Układanie kostki brukowej 8 cm","m²",base.label,"m2")).toMatchObject({kind:"similar",score:99});
 for(const label of ["Ułożenie kostki brukowej 6 cm","Rozbiórka kostki brukowej 8 cm","Ułożenie kostki granitowej 8 cm","Ułożenie kostki brukowej","Ułożenie kostki brukowej 8 cm bez materiału","Ułożenie kostki brukowej 8 cm na podsypce"])expect(rateSimilarity("Układanie kostki brukowej 8 cm","m2",label,"m2")).toBeNull();
 expect(rateSimilarity(base.label,"m3",base.label,"m2")).toBeNull();
 expect(rateSimilarity("rura PE DN110 PN16","m","rura PE DN110 PN10","m")).toBeNull();
});
test("latest confirmed sourced line costs remain separate, not total or new price",()=>{
 const r=findRatePreviews([make("current",[base]),make("old",[base,{...base,id:"pending",pricing_state:"pending"},{...base,id:"unsourced",price_reference:""},{...base,id:"wrong",label:"Ułożenie kostki brukowej 6 cm"}]),make("other",[{...base,id:"exact",label:"Układanie kostki brukowej 8 cm",material:120,quantity:200}])],"Układanie kostki brukowej 8 cm","m²","current",now);
 expect(r.matches.map(v=>v.rowId)).toEqual(["exact","r"]);
 expect(r.matches[0]).toMatchObject({direct:170,quantity:200,previousLaborRate:30,similarity:{kind:"exact"}});
 expect(r.matches[1].direct).toBe(150);
 expect(r.checkedCases).toBe(2);expect(r.checkedRows).toBe(5);
 expect(r.matches[1].source).toBe("Kosztorys 2026");
});
test("duplicate IDs, invalid/older ambiguous revisions and cap are explicit",()=>{
 const cases=[make("a",[base,base]),{...make("b",[base]),revisions:[...make("b",[base]).revisions,...make("b",[base]).revisions]},...Array.from({length:RATE_PREVIEW_CASE_LIMIT},(_,i)=>make("c"+i,[base]))];
 const r=findRatePreviews(cases,base.label,base.unit,"current",now);
 expect(r.checkedCases).toBeLessThanOrEqual(RATE_PREVIEW_CASE_LIMIT);expect(r.invalid).toBe(1);expect(r.matches).toHaveLength(5);expect(r.matched).toBe(RATE_PREVIEW_CASE_LIMIT-2);
});
