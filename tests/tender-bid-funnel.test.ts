import {expect,test} from "vitest";
import {appendFunnelRecord,cohortBoundary,funnelCase,funnelReport,readFunnelBook,type FunnelContext,type FunnelEvent,type FunnelCase} from "../lib/tenders/bid-funnel";
import {appendOrganizationLink,organizationCandidates,organizationCandidateKey,readOrganizationBook} from "../lib/tenders/organization-register";
import {appendLotRecord,readLotBook,type LotValue} from "../lib/tenders/market-lots";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),actor=id(99),now="2026-12-26T14:00:00Z",pub="2026-12-01T10:00:00Z",deadline="2026-12-10T10:00:00Z",open="2026-12-10T11:00:00Z",award="2026-12-15T10:00:00Z",submitted="2026-12-10T09:00:00Z",source="https://platformazakupowa.pl/transakcja/123456",nip="1234563218",other="8567346215";
const c:FunnelCase={id:id(1),title:"Budowa",reference:"ZP.TEST/26",external_id:"2026/BZP 00000001/01",source:"bzp",buyer:"Gmina",source_url:source,procedure_url:source,published_at:pub,offer_deadline:deadline,source_revision_published_at:null,status:"submitted",created_at:pub,updated_at:now};
const event=(n:number,kind:string,detail:unknown,created_at=now):FunnelEvent=>({id:id(n),tender_id:c.id,kind,detail,created_at});
const original=event(2,"source_added",{source_url:source,notice_external_id:c.external_id,notice_published_at:pub,original_formal_evidence:{lots:"no"}},pub),opening=event(3,"market_opening_logged",{sourceUrl:source,publishedAt:open,offers:[{bidder:"Alfa Spółka",gross:1200},{bidder:"Beta Spółka",gross:1000}]},open),selected=event(4,"market_award_logged",{sourceUrl:source,publishedAt:award,outcome:"selected",bidder:"Beta Spółka",gross:1000,note:"Wyższa cena oferty Alfa Spółka"},award);
const candidate=organizationCandidates(c,[opening],[selected]).candidates.find(x=>x.role==="award")!;
const organizations=appendOrganizationLink(readOrganizationBook({})!,{candidateKey:organizationCandidateKey(candidate),confirmed:true,identity:{name:"Beta Spółka",nip:other,regon:null,sourceUrl:source,sourceDay:"2026-12-15",quote:`Beta Spółka; NIP: ${other}`}},[candidate],id(9),actor,now,"2026-12-26")!;
const ctx:FunnelContext={case:{...c,organizations},events:[original,opening,selected,event(5,"hypothetical_price_frozen",{not_submitted:true,gross:1150}),event(6,"case_changed",{from:"priced",to:"submitted"})],revisions:[{tender_id:c.id,revision:1,created_at:open}],docs:[],eventsComplete:true,revisionsComplete:true,docsComplete:true};
const sub={kind:"submission",scope:"whole",bidder:"Alfa Spółka",nip,submittedAt:submitted,receiptRef:"UPO TEST-1",legacy:false,supersedes:null};
const add=(x:FunnelContext,value:unknown,n:number)=>appendFunnelRecord(x,{value,confirmed:true},id(n),actor,new Date(Date.parse(now)+n*1000).toISOString());
const withBook=(x:FunnelContext,b:unknown):FunnelContext=>({...x,case:{...x.case,book:b}});
test("current phase and historical price are not submission; exact receipt and NIP-bound result",()=>{
 expect(funnelCase(ctx,now)).toMatchObject({status:"submitted",priced:true,submissions:[],outcome:"unresolved"});
 const book=add(ctx,sub,10)!;expect(book).not.toBeNull();const x=withBook(ctx,book);
 expect(funnelCase(x,now)).toMatchObject({outcome:"loss",submissions:[{current:true,outcome:{state:"loss",resultId:selected.id}}]});
 const reason={kind:"reason",scope:"whole",target:"loss",category:"price",note:"Wyższa cena oferty Alfa Spółka",basis:"documented_reason",anchor:`${id(10)}:${id(4)}`,supersedes:null};
 expect(add(x,{...reason,note:"Niepotwierdzony domysł"},11)).toBeNull();const b=add(x,reason,11)!;expect(b).not.toBeNull();
 const report=funnelReport([withBook(x,b)],1,now);expect(report.counts).toMatchObject({cases:1,priced:1,submitted:1,loss:1,win:0});expect(report.reasons).toEqual({"loss:price":1});expect(report.unrecorded.loss).toBe(0);expect(report.rows[0]).not.toHaveProperty("history");
 const won=add(ctx,{...sub,nip:other,bidder:"Beta Spółka"},12)!;expect(funnelCase(withBook(ctx,won),now).outcome).toBe("win");
});
test("no invented scope, missing identity, conflicting source, stale revision, or invalid/late receipt",()=>{
 for(const val of [{...sub,nip:"123"},{...sub,receiptRef:""},{...sub,submittedAt:open},{...sub,scope:id(60)},{...sub,legacy:true}])expect(add(ctx,val,10)).toBeNull();
 const b=add(ctx,sub,10)!;for(const x of [{...ctx,case:{...ctx.case,organizations:null}},{...ctx,events:[...ctx.events,{...selected,id:id(12)}]},{...ctx,eventsComplete:false},{...ctx,case:{...ctx.case,source_revision_published_at:"2026-12-19T10:00:00Z"}}])expect(funnelCase(withBook(x,b),now).outcome).toBe("unresolved");
 const stale=funnelReport([withBook({...ctx,case:{...ctx.case,source_revision_published_at:"2026-12-19T10:00:00Z"}},b)],2,now);expect(stale).toMatchObject({partial:true,counts:{submitted:1,unresolved:1,win:0,loss:0}});
 const legacy={...ctx,case:{...ctx.case,offer:{receipt:"Potwierdzenie",submitted_at:submitted,revision:1}}};expect(funnelReport([legacy],1,now).counts).toMatchObject({submitted:0,legacyUnscoped:1});expect(add(legacy,{...sub,legacy:true},10)).not.toBeNull();
});
test("actual rejection and no-bid decisions, corrections/withdrawal, dedup and unrecorded",()=>{
 const rejected={...ctx,case:{...ctx.case,status:"rejected"},events:[event(21,"case_changed",{from:"formal",to:"rejected"})],revisions:[]};
 const reason={kind:"reason",scope:"whole",target:"rejected",category:"formal",note:"Brakuje wymaganej referencji",basis:"own_decision",anchor:id(21),supersedes:null};
 expect(funnelReport([rejected],1,now).unrecorded.rejected).toBe(1);const b=add(rejected,reason,22)!;expect(b).not.toBeNull();const x=withBook(rejected,b);expect(add(x,reason,23)).toBeNull();
 const y=withBook(x,add(x,{...reason,category:"deadline",note:"Brak zasobów",supersedes:id(22)},23));expect(funnelReport([y,y],1,now)).toMatchObject({partial:true,counts:{cases:1,rejected:1},reasons:{"rejected:deadline":1}});
 const z=withBook(y,add(y,{kind:"withdraw",target:id(23),note:"Błąd decyzji"},24));expect(funnelReport([z],1,now).unrecorded.rejected).toBe(1);expect(readFunnelBook(z.case.book)?.records).toHaveLength(3);
 const noBid={kind:"reason",scope:"whole",target:"no_bid",category:"strategy",note:"Decyzja firmy",basis:"own_decision",anchor:null,supersedes:null};expect(funnelCase(withBook(rejected,add(rejected,noBid,25)),now).noBid).toBe(true);
 expect(add(withBook(ctx,add(ctx,sub,10)),noBid,26)).toBeNull();
});
test("lot outcomes independent, both win/loss mixed; no inferred whole award",()=>{
 const def=(part:string,name:string):LotValue=>({kind:"lot",part,name,scope:"Roboty budowlane",supersedes:null,evidence:{sourceUrl:source,publishedAt:pub,locator:"str. 1",quote:`ZP.TEST/26 ${part} ${name} Roboty budowlane`,documentId:null,documentVersion:null}});
 let lots=appendLotRecord(readLotBook(null)!,{value:def("Część 1","Chodniki"),confirmed:true},c,[],id(30),actor,now)!;
 lots=appendLotRecord(lots,{value:def("Część 2","Sieć"),confirmed:true},c,[],id(31),actor,now)!;
 const r=(part:string,name:string,definitionId:string,bidder:string,n:string):LotValue=>({kind:"selected",part,definitionId,supersedes:null,bidder,gross:1000,reason:null,evidence:{sourceUrl:source,publishedAt:award,locator:"str. 1",quote:`ZP.TEST/26 ${part} ${name}\nWybrano ${bidder}; NIP: ${n}; brutto: 1000`,documentId:null,documentVersion:null}});
 lots=appendLotRecord(lots,{value:r("Część 1","Chodniki",id(30),"Alfa Spółka",nip),confirmed:true},c,[],id(32),actor,now)!;
 lots=appendLotRecord(lots,{value:r("Część 2","Sieć",id(31),"Beta Spółka",other),confirmed:true},c,[],id(33),actor,now)!;
 const x={...ctx,case:{...ctx.case,lots}};expect(add(x,sub,40)).toBeNull();const a=withBook(x,add(x,{...sub,scope:id(30)},41));const b=withBook(a,add(a,{...sub,scope:id(31),receiptRef:"UPO TEST-2"},42));expect(funnelCase(b,now)).toMatchObject({outcome:"mixed",submissions:[{outcome:{state:"win"}},{outcome:{state:"loss"}}]});expect(funnelReport([b],1,now).counts).toMatchObject({submitted:1,mixed:1,win:0,loss:0});
});
test("Warsaw dates across DST",()=>{expect(cohortBoundary("2026-01-01")).toBe("2025-12-31T23:00:00.000Z");expect(cohortBoundary("2026-07-01")).toBe("2026-06-30T22:00:00.000Z");expect(cohortBoundary("2026-02-31")).toBeNull();});
