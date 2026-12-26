import {expect,test} from "vitest";
import {appendLotRecord,readLotBook,lotViews,withdrawLotRecord,lotPart,type LotCase,type LotValue,type LotEvidence,type LotDoc} from "../lib/tenders/market-lots";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),actor=id(99),source="https://platformazakupowa.pl/transakcja/123456",pub="2026-12-01T10:00:00Z",deadline="2026-12-10T10:00:00Z",open="2026-12-10T11:00:00Z",award="2026-12-15T10:00:00Z",now="2026-12-26T14:00:00Z",ref="ZP.TEST/26";
const c:LotCase={id:id(1),reference:ref,external_id:null,source_url:source,procedure_url:source,published_at:pub,offer_deadline:deadline,source_revision_published_at:null};
const ev=(quote:string,publishedAt=pub):LotEvidence=>({sourceUrl:source,publishedAt,locator:"str. 2",quote,documentId:null,documentVersion:null});
const def=(part:string,name:string,scope:string):LotValue=>({kind:"lot",part,name,scope,supersedes:null,evidence:ev(`${ref} ${part} ${name}\n${scope}`)});
const a=def("Część 1","Chodniki","Ułożenie kostki betonowej 8 cm"),b=def("Część 2","Kanalizacja","Budowa sieci DN200"),empty=readLotBook(null)!;
const add=(book:NonNullable<ReturnType<typeof readLotBook>>,value:LotValue,n:number,at=now,cs=c,docs:LotDoc[]=[])=>appendLotRecord(book,{value,confirmed:true},cs,docs,id(n),actor,at);
const book=add(add(empty,a,10)!,b,11)!;
const oa:LotValue={kind:"opening",part:"Część 1",definitionId:id(10),supersedes:null,count:2,budgetGross:1500,offers:[{bidder:"Alfa Spółka",gross:1200},{bidder:"Beta Spółka",gross:1000}],evidence:ev(`${ref} Część 1 Chodniki informacja z otwarcia\nLiczba ofert: 2\nBudżet brutto: 1500\nAlfa Spółka brutto: 1200\nBeta Spółka 1000 zł brutto`,open)};
const ob:LotValue={kind:"opening",part:"Część 2",definitionId:id(11),supersedes:null,count:null,budgetGross:null,offers:[{bidder:"Gamma Spółka",gross:900},{bidder:"Delta Spółka",gross:null}],evidence:ev(`${ref} Część 2 Kanalizacja informacja z otwarcia\nGamma Spółka brutto: 900\nDelta Spółka cena nieustalona`,open)};
const ra:LotValue={kind:"selected",part:"Część 1",definitionId:id(10),supersedes:null,bidder:"Beta Spółka",gross:1000,reason:null,evidence:ev(`${ref} Część 1 Chodniki\nWybrano Beta Spółka brutto: 1000`,award)};
const rb:LotValue={kind:"selected",part:"Część 2",definitionId:id(11),supersedes:null,bidder:"Gamma Spółka",gross:900,reason:null,evidence:ev(`${ref} Część 2 Kanalizacja\nWybrano Gamma Spółka brutto: 900`,award)};
test("separate lot scope, independent winners, full ranking only with explicit count and all prices",()=>{
 let x=add(book,oa,12)!;x=add(x,ob,13)!;x=add(x,ra,14)!;x=add(x,rb,15)!;expect(readLotBook(JSON.parse(JSON.stringify(x)))).toEqual(x);
 expect(lotViews(x,c,[])).toMatchObject([{definitionCurrent:true,openingCurrent:true,resultCurrent:true,complete:true,reportedCount:2,lowest:1000,highest:1200,budgetGross:1500,ranked:[{bidder:"Beta Spółka",rank:1},{bidder:"Alfa Spółka",rank:2}],result:{value:{bidder:"Beta Spółka",gross:1000}},selectedInOpening:true},{definitionCurrent:true,openingCurrent:true,resultCurrent:true,complete:false,reportedCount:null,observedCount:2,lowest:null,ranked:[{bidder:"Gamma Spółka",rank:null}],result:{value:{bidder:"Gamma Spółka",gross:900}},selectedInOpening:true}]);
 expect(add(x,rb,16)).toBeNull();
});
test("reject cross-lot/source/basis/amount ambiguity, nonexistent IDs and false counts",()=>{
 expect(lotPart("Część 10")).toBe("10");expect(lotPart("Część budynku")).toBeNull();
 for(const val of [{...oa,part:"Część 2"},{...oa,definitionId:id(11)},{...oa,count:3},{...oa,evidence:{...oa.evidence,quote:oa.evidence.quote.replace("Część 1","Część 10")}},{...oa,evidence:{...oa.evidence,quote:oa.evidence.quote+"\nCzęść 2 Kanalizacja"}},{...oa,evidence:{...oa.evidence,quote:oa.evidence.quote.replace("Beta Spółka 1000 zł brutto","Beta Spółka netto: 1000")}},{...oa,evidence:{...oa.evidence,quote:oa.evidence.quote.replace("brutto: 1200","brutto: 1300, numer 1200")}},{...oa,evidence:{...oa.evidence,quote:oa.evidence.quote.replace("brutto: 1200","brutto: 1200 lub brutto: 1300")}},{...oa,evidence:{...oa.evidence,sourceUrl:"https://wrong.example/lot"}},{...oa,evidence:{...oa.evidence,publishedAt:pub}},{...oa,offers:[{bidder:"Alfa Spółka",gross:1200},{bidder:"ALFA SPÓŁKA",gross:1200}]},{...oa,budgetGross:1200}])expect(add(book,val as LotValue,12)).toBeNull();
 expect(add(book,{...ra,evidence:{...ra.evidence,quote:"ZP.TEST/26 Część 1 Chodniki\nNie wybrano Beta Spółka brutto: 1000"}},13)).toBeNull();
});
test("chronology, later actual cancellation only for one lot, historical opening retained; source revision makes current state stale",()=>{
 const x=add(add(add(add(book,oa,12)!,ob,13)!,ra,14)!,rb,15)!;
 const cancel:LotValue={kind:"cancelled",part:"Część 1",definitionId:id(10),supersedes:id(14),bidder:null,gross:null,reason:"Brak środków",evidence:ev(`${ref} Część 1 Chodniki\nUnieważniono. Brak środków`,"2026-12-18T10:00:00Z")};
 expect(add(x,{...cancel,evidence:{...cancel.evidence,publishedAt:award}},16)).toBeNull();
 expect(add(x,{...cancel,supersedes:id(15)},16)).toBeNull();
 const y=add(x,cancel,16)!;expect(lotViews(y,c,[])).toMatchObject([{result:{value:{kind:"cancelled"}},complete:true},{result:{value:{kind:"selected",bidder:"Gamma Spółka"}}}]);
 expect(lotViews(y,{...c,source_revision_published_at:"2026-12-20T10:00:00Z"},[]).every(v=>!v.definitionCurrent&&!v.openingCurrent&&!v.resultCurrent&&v.ranked.length===0)).toBe(true);
 expect(add(y,{...oa,supersedes:id(12),evidence:{...oa.evidence,publishedAt:"2026-12-19T10:00:00Z"}},17)).toBeNull();
});
test("withdraw wrong publication, never silently restore predecessor; correct same-source same-time, preserve history",()=>{
 const x=add(add(book,oa,12)!,ra,14)!;
 const w=withdrawLotRecord(x,id(14),"Błąd odczytu",id(16),actor,"2026-12-26T14:01:00Z")!;expect(lotViews(w,c,[])[0].resultCurrent).toBe(false);
 expect(withdrawLotRecord(w,id(14),"Duplikat",id(17),actor,"2026-12-26T14:02:00Z")).toBeNull();
 const corrected={...ra,supersedes:id(14)} as LotValue;
 const y=add(w,corrected,18,"2026-12-26T14:02:00Z")!;expect(lotViews(y,c,[])[0].resultCurrent).toBe(true);expect(y.withdrawals).toHaveLength(1);expect(y.records).toHaveLength(5);
 const z=withdrawLotRecord(y,id(10),"Błędny zakres",id(19),actor,"2026-12-26T14:03:00Z")!;expect(lotViews(z,c,[])[0]).toMatchObject({definitionCurrent:false,openingCurrent:false,resultCurrent:false,ranked:[]});
});
test("document quote exact version and count zero explicitly distinguished from absent; wrong scope not inferred",()=>{
 const doc:LotDoc={id:id(30),title:"SWZ",version:1,source_url:"https://platformazakupowa.pl/file/123",content_excerpt:a.evidence.quote};
 const ad={...a,evidence:{...a.evidence,sourceUrl:doc.source_url!,documentId:doc.id,documentVersion:1}} as LotValue;
 const x=add(empty,ad,10,now,c,[doc])!;expect(lotViews(x,c,[doc])[0].definitionCurrent).toBe(true);
 expect(lotViews(x,c,[doc,{...doc,id:id(31),version:2}])[0].definitionCurrent).toBe(false);
 expect(add(x,oa,12,now,c,[])).toBeNull();
 const zero={...oa,count:0,offers:[],budgetGross:null,evidence:ev(`${ref} Część 1 Chodniki informacja z otwarcia\nLiczba ofert: 0`,open)} as LotValue;
 expect(lotViews(add(x,zero,12,now,c,[doc])!,c,[doc])[0]).toMatchObject({complete:true,reportedCount:0,observedCount:0,lowest:null});
 const missing={...zero,count:null,evidence:ev(`${ref} Część 1 Chodniki informacja z otwarcia`,open)} as LotValue;expect(lotViews(add(x,missing,12,now,c,[doc])!,c,[doc])[0]).toMatchObject({complete:false,reportedCount:null,observedCount:0});
});

test("explicit two-column gross table; rejects ambiguous net/total rows and duplicate counts",()=>{
 const t={...oa,evidence:{...oa.evidence,quote:`${ref} Część 1 Chodniki informacja z otwarcia\nLiczba ofert: 2\nBudżet brutto: 1500\nWykonawca\tCena brutto [PLN]\nAlfa Spółka\t1200,00\nBeta Spółka\t1000,00`}} as LotValue;
 expect(add(book,t,12)).not.toBeNull();
 for(const quote of [t.evidence.quote.replace("Cena brutto","Cena netto"),t.evidence.quote.replace("1200,00","1200,00 1400,00"),t.evidence.quote+"\nLiczba ofert: 3",t.evidence.quote.replace("Cena brutto [PLN]","Cena brutto [PLN]\tCena netto")])expect(add(book,{...t,evidence:{...t.evidence,quote}},12)).toBeNull();
});
