import {describe,it,expect} from "vitest";
import {tenderFit,fitChoice,fitChecklistPatch} from "../lib/tenders/fit-score";
import {readFileSync} from "node:fs";
import {tenderLocation} from "../components/company/tender-loop-view";
const base={title:"Budowa kanalizacji sanitarnej",location:{bucket:"inside" as const,label:"ok. 5 km w linii prostej"},locationVerified:true,industries:["sanitary"],keywords:["kanalizacji"]};
describe("TenderLoop fit score and evidence",()=>{
 it("title clue is not scored as scope match; verified geography yields an honest interval",()=>{const result=tenderFit(base);expect(result).toMatchObject({lower:40,upper:100,score:null,coverage:40,assessed:1,matchingHints:["Sanitarna"],keywordMatch:true});expect(result.criteria.map(c=>c.status)).toEqual(["match","unknown","unknown"]);});
 it("missing evidence is unknown even for all legacy formal checks",()=>{const r=tenderFit({...base,locationVerified:false,formal_checklist:{scope:true,qualifications:true,documents:true,deadline:true,site_visit:true,wadium:true}});expect(r).toMatchObject({lower:0,upper:100,coverage:0,score:null,formalChecked:6});});
 it("an explicit mismatch is known, not missing",()=>{const r=tenderFit({...base,formal_checklist:{fit_scope:true,fit_references:false}});expect(r).toMatchObject({lower:70,upper:70,score:70,coverage:100});});
 it("uses verified radius not buyer headquarters, ignores borderline and mixed positions",()=>{for(const bucket of ["mixed","borderline","unknown"] as const){expect(tenderFit({...base,location:{label:"xx",bucket}}).coverage).toBe(0);}const location=tenderLocation({latitude:54,longitude:18,location_accuracy_km:2},{center_lat:52.808,center_lon:17.199,radius_km:40});expect(tenderFit({...base,location}).upper).toBe(60);expect(tenderFit({...base,location,locationVerified:false}).upper).toBe(100);});
 it("does not infer negative fit from unrecognized title or absent profile",()=>{const r=tenderFit({...base,title:"Zadanie 3",industries:[],keywords:[],locationVerified:false});expect(r).toMatchObject({lower:0,upper:100,coverage:0,matchingHints:[]});});
 it("temporarily hides explicit checks while clarification changes remain unresolved",()=>{const r=tenderFit({...base,reviewStale:true,formal_checklist:{fit_scope:true,fit_references:false}});expect(r).toMatchObject({lower:40,upper:100,coverage:40,score:null});expect(r.criteria[1].explanation).toContain("nierozliczone wyjaśnienia");});
 it("round-trips explicit yes/no while leaving unknown absent, compatible with bool-only checklist API",()=>{const f=new FormData();f.set("fit_scope","yes");f.set("fit_references","no");const patch=fitChecklistPatch(f);expect(patch).toEqual({fit_scope:true,fit_references:false});expect(fitChoice(patch,"fit_references")).toBe("no");f.set("fit_references","");expect(fitChecklistPatch(f)).toEqual({fit_scope:true});expect(fitChoice({},"fit_scope")).toBe("");});
 it("decision tab has source-verified location, scope and reference controls, no new API",()=>{const s=readFileSync("components/company/TenderLoop.tsx","utf8");expect(s).toContain("<TenderFitScore input=");expect(s).toContain('location_review_status==="located"');expect(s).toContain("fitChecklistPatch(data)");expect(s).toContain('id="tender-formal-editor"');});
});

import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import TenderFitScore from "../components/company/TenderFitScore";
it("renders the real fit panel with range, explicit coverage, source hints and manual edit",()=>{
 const html=renderToStaticMarkup(createElement(TenderFitScore,{input:base,onEdit:()=>{}}));
 expect(html).toContain("40–100%");expect(html).toContain("Pokrycie danych oceny");expect(html).toContain("Nieustalone");expect(html).toContain("Sanitarna");expect(html).toContain("Uzupełnij ocenę zakresu i kwalifikacji");
 const full=renderToStaticMarkup(createElement(TenderFitScore,{input:{...base,formal_checklist:{fit_scope:true,fit_references:true}}}));expect(full).toContain("100%");expect(full).toContain("Wszystkie kryteria ocenione");expect(full).not.toContain("Uzupełnij ocenę zakresu i kwalifikacji");
});
