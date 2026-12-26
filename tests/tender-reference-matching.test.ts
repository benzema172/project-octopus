import {describe,it,expect} from "vitest";
import {parseCompanyEvidence,parseCompanyEvidenceState,type CompanyEvidence} from "../lib/tenders/company-evidence";
import {parseReferenceCriterion,referenceCandidates,referenceSelection,type ReferenceCriterion} from "../lib/tenders/reference-matching";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const r:CompanyEvidence={id:id(1),type:"reference",title:"Wodociąg i roboty ziemne",issuer:"Gmina testowa",reference:"R1",scope:"Budowa sieci wodociągowej oraz roboty ziemne",issuedOn:"2026-01-02",validity:"no_expiry",validUntil:null,valueNet:100000,source:"Katalog R1",reviewed:true,archived:false,referenceWork:{workIdentifier:"Umowa TEST-1",completedOn:"2025-12-01",valueGross:123000,valuedScope:"Sieci wodociągowej; roboty ziemne"}};
const c:ReferenceCriterion={count:2,phrases:["sieci wodociągowej","roboty ziemne"],from:"2022-01-01",to:"2026-12-26",basis:"gross",minimum:120000};
const today="2026-12-26";
const state=(records:CompanyEvidence[])=>({revision:1,records});
describe("dopasowanie referencji",()=>{
 it("validates backward-compatible evidence, rejects foreign field, impossible date and gross below net",()=>{
  const legacy={...r};delete legacy.referenceWork;expect(parseCompanyEvidence([legacy])).toEqual([legacy]);
  expect(parseCompanyEvidenceState(state([r]))).toEqual(state([r]));
  for(const referenceWork of [{...r.referenceWork,completedOn:"2026-02-01"},{...r.referenceWork,completedOn:"2025-02-30"},{...r.referenceWork,valueGross:90000},{...r.referenceWork,valuedScope:""},{...r.referenceWork,personalId:"123"}])expect(parseCompanyEvidence([{...r,referenceWork}])).toBeNull();
  expect(parseCompanyEvidence([{...r,type:"insurance"}])).toBeNull();
  expect(parseCompanyEvidence([{...r,referenceWork:{workIdentifier:null,completedOn:null,valueGross:null,valuedScope:null}}])).not.toBeNull();
 });
 it("requires explicit validated criteria and never substitutes gross/net or issue date",()=>{
  expect(parseReferenceCriterion(c)).toEqual(c);
  for(const x of [{...c,count:0},{...c,from:"2027-01-01"},{...c,minimum:0},{...c,minimum:null},{...c,basis:"none"},{...c,phrases:["sieci","SIECI"]}])expect(parseReferenceCriterion(x)).toBeNull();
  expect(referenceCandidates(state([r]),c,today)[0]).toMatchObject({status:"candidate",checks:{scope:"match",completion:"match",value:"match",valuedScope:"match",evidence:"current"}});
  expect(referenceCandidates(state([r]),{...c,basis:"net"},today)[0]).toMatchObject({status:"outside",checks:{value:"below"}});
  const noGross={...r,referenceWork:{...r.referenceWork!,valueGross:null}};
  expect(referenceCandidates(state([noGross]),c,today)[0]).toMatchObject({status:"review",checks:{value:"unknown"}});
  const legacy={...r};delete legacy.referenceWork;
  expect(referenceCandidates(state([legacy]),c,today)[0]).toMatchObject({status:"review",checks:{completion:"unknown",value:"unknown",valuedScope:"review"}});
  expect(referenceCandidates(state([r]),{...c,from:"2026-01-01"},today)[0]).toMatchObject({status:"outside",checks:{completion:"outside"}});
 });
 it("scope match uses whole literal phrases only; unknown/expired/unreviewed cannot be selected; valued scope separate",()=>{
  for(const rec of [{...r,scope:"Budowa sieci wodociągowej i roboty ziemneXX"},{...r,referenceWork:{...r.referenceWork!,valuedScope:"Wartość całej szkoły"}},{...r,reviewed:false},{...r,validity:"dated" as const,validUntil:"2026-10-01"},{...r,referenceWork:{...r.referenceWork!,workIdentifier:null}}]){
   const rows=referenceCandidates(state([rec]),c,today);expect(rows[0].status).toBe("review");expect(referenceSelection(rows,[r.id],2).valid).toBe(false);
  }
  expect(referenceCandidates(state([{...r,archived:true},{...r,id:id(2),type:"insurance"}]),c,today)).toEqual([]);
 });
 it("deduplicates work identifiers, counts but never sums and leaves qualification undecided",()=>{
  const same={...r,id:id(2),reference:"R2",referenceWork:{...r.referenceWork!,workIdentifier:"UMOWA test 1"}};
  const separate={...r,id:id(3),reference:"R3",referenceWork:{...r.referenceWork!,workIdentifier:"Umowa TEST-2"}};
  const below={...r,id:id(4),reference:"R4",valueNet:70000,referenceWork:{...r.referenceWork!,valueGross:86100,workIdentifier:"Umowa TEST-3"}};
  const rows=referenceCandidates(state([r,same,separate,below]),c,today);
  expect(rows.filter(x=>x.duplicate).length).toBe(2);
  expect(referenceSelection(rows,[r.id,same.id],2)).toMatchObject({valid:false,count:0});
  expect(referenceSelection(rows,[r.id,separate.id],2)).toMatchObject({valid:true,count:2,required:2});
  expect(referenceSelection(rows,[below.id,separate.id],2).valid).toBe(false);
  expect(referenceSelection(rows,[id(99)],2).valid).toBe(false);
 });
});
