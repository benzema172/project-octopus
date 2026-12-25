import {expect,test} from "vitest";
import {reviewReissue,linkGraphSafe,type ReissueCase} from "../lib/tenders/reissue";
const old:ReissueCase={id:"old",title:"Roboty wodne",reference:"ZP.1.2026",buyer:"Gmina",source:"bzp",external_id:"2026/BZP 00000001/01",status:"observed",offer_deadline:"2026-12-01T10:00:00Z",source_url:"https://platformazakupowa.pl/transakcja/1",procedure_url:null,published_at:"2026-11-20T08:00:00Z",updated_at:"2026-12-03T08:00:00Z",source_revision_published_at:null,value_pln:500000,value_basis:"net",value_kind:"official_estimate",value_source_url:"https://example.test/estimate",value_evidence:"wartość szacunkowa",value_recorded_at:"2026-11-20T09:00:00Z"};
const next:ReissueCase={...old,id:"next",reference:"ZP.2.2026",external_id:"2026/BZP 00000002/01",source_url:"https://platformazakupowa.pl/transakcja/2",published_at:"2026-12-04T08:00:00Z",updated_at:"2026-12-04T08:00:00Z",offer_deadline:"2027-01-03T10:00:00Z",value_pln:600000};
const cancel={id:"cancel",tender_id:old.id,kind:"market_award_logged",detail:{outcome:"cancelled",note:"Brak środków",publishedAt:"2026-12-03T08:00:00Z",sourceUrl:"https://platformazakupowa.pl/transakcja/1"},created_at:"2026-12-03T09:00:00Z"};
const opening={id:"opening",tender_id:old.id,kind:"market_opening_logged",detail:{publishedAt:"2026-12-01T11:00:00Z",sourceUrl:"https://platformazakupowa.pl/transakcja/1",budgetGross:475000,offers:[]},created_at:"2026-12-01T11:00:00Z"};
const input={previousReference:old.reference,currentReference:next.reference,quote:"Ponowienie postępowania ZP.1.2026 pod numerem ZP.2.2026 ",sourceUrl:next.source_url,confirmed:true};
const now=new Date("2026-12-25T13:00:00Z");
test("separate exact identities, cancellation and quote preserve sourced amounts separately",()=>{
 const r=reviewReissue(old,next,[cancel,opening],[],input,now)!;
 expect(r.previous.id).toBe("old");expect(r.current.id).toBe("next");
 expect(r.previous.amounts).toEqual([{label:"official_estimate",amount:500000,basis:"net",sourceUrl:"https://example.test/estimate"},{label:"opening_budget",amount:475000,basis:"gross",sourceUrl:old.source_url}]);
 expect(r.current.amounts[0].amount).toBe(600000);
 expect(r.cancellation.eventId).toBe("cancel");expect(r.verification).toBe("manual_source_review");
});
test("reject similar title, prefix references, unrelated buyer, same original, wrong link, stale and competing results",()=>{
 for(const patch of [{quote:"Ponowienie Roboty wodne"},{quote:"Ponowienie ZP.1.20260 pod numerem ZP.2.2026"},{quote:"ZP.1.2026 i ZP.2.2026"},{quote:"Nie ponowiono ZP.1.2026 pod numerem ZP.2.2026"},{sourceUrl:"https://evil.test/new"},{confirmed:false}])expect(reviewReissue(old,next,[cancel],[],{...input,...patch},now)).toBeNull();
 for(const patch of [{buyer:"Inna gmina"},{external_id:old.external_id},{source_url:old.source_url},{published_at:"2026-12-02T08:00:00Z"},{reference:old.reference}])expect(reviewReissue(old,{...next,...patch},[cancel],[],input,now)).toBeNull();
 expect(reviewReissue(old,next,[],[],input,now)).toBeNull();
 expect(reviewReissue({...old,source_revision_published_at:"2026-12-04T10:00:00Z"},next,[cancel],[],input,now)).toBeNull();
 const selection={...cancel,id:"winner",detail:{...cancel.detail,outcome:"selected",bidder:"A",gross:100000}};
 expect(reviewReissue(old,next,[cancel,selection],[],input,now)).toBeNull();
 expect(reviewReissue(old,next,[cancel,{...cancel,id:"duplicate"}],[],input,now)).toBeNull();
 expect(reviewReissue(old,next,Array(61).fill(cancel),[],input,now)).toBeNull();
});
test("invalid source values and future budgets never invented; graph rejects cycles and conflicting predecessor",()=>{
 const r=reviewReissue({...old,value_evidence:null},next,[cancel,{...opening,detail:{...opening.detail,publishedAt:"2027-01-01T12:00:00Z"}}],[],input,now)!;
 expect(r.previous.amounts).toEqual([]);
 const rows=[{tender_id:"b",detail:{previous:{id:"a"},current:{id:"b"}}}];
 expect(linkGraphSafe(rows,"b","c")).toBe(true);
 expect(linkGraphSafe(rows,"b","a")).toBe(false);
 expect(linkGraphSafe(rows,"x","b")).toBe(false);
 expect(linkGraphSafe(rows,"a","b")).toBe(true);
 expect(linkGraphSafe([{tender_id:"b",detail:{}}],"a","c")).toBe(false);
});
