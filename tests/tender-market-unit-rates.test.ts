import {expect,test} from "vitest";
import {marketUnit,unitLineCents,marketRateAnchors,appendMarketRate,revokeMarketRate,readMarketRateBook,activeMarketRates,rateCurrent,compareUnitRates,comparableRateKey,type MarketRate,type MarketRateCase,type MarketRateDoc} from "../lib/tenders/market-unit-rates";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),actor=id(99),now="2026-12-26T14:00:00Z",pub="2026-12-01T10:00:00Z",open="2026-12-10T10:00:00Z",url="https://platformazakupowa.pl/transakcja/123456";
const c:MarketRateCase={id:id(1),title:"Budowa chodnika",reference:"ZP.TEST/26",buyer:"Gmina",source_url:url,published_at:pub,offer_deadline:open,source_revision_published_at:null};
const o={id:id(2),detail:{sourceUrl:url,publishedAt:open,offers:[{bidder:"A Spółka",gross:2000}]}};
const anchors=marketRateAnchors(c,[o],[],now),a=anchors[0];
function fixture(price=75,total=1500):MarketRate{return {anchor:a,caseRef:c.reference!,part:"Część A",position:"P-12",label:"Ułożenie kostki brukowej",technology:"Mechanicznie",material:"Kostka betonowa",dimensions:"8 cm",scope:"Z podsypką",unit:"m²",quantity:20,unitPrice:price,lineTotal:total,basis:"net",coverage:"full",evidence:{sourceUrl:url,sourceDay:"2026-12-10",locator:"str. 2, wiersz 12",column:"Cena jedn. netto",quote:"ZP.TEST/26 A Spółka Część A P-12 Ułożenie kostki brukowej Mechanicznie Kostka betonowa 8 cm Z podsypką 20 m² Cena jedn. netto "+price.toLocaleString("pl-PL")+" Wartość: "+total.toLocaleString("pl-PL"),documentId:null,documentVersion:null}};}
const empty=readMarketRateBook(null)!;
const bind=(rate:MarketRate,n=10)=>appendMarketRate(empty,{rate,confirmed:true},c,anchors,[],id(n),actor,now)!;
test("normalizes explicit units and exact rounded line, rejects uncorroborated numbers/VAT/scope",()=>{
 expect(marketUnit("m2")).toBe("m²");expect(marketUnit("m")).toBe("mb");expect(marketUnit("m3")).toBe("m³");expect(marketUnit("kg")).toBeNull();
 expect(unitLineCents(1.125,10.01)).toBe(1126);expect(unitLineCents(1.1234,10)).toBeNull();
 const r=fixture(),book=bind(r);expect(activeMarketRates(book)).toHaveLength(1);
 for(const bad of [{...r,lineTotal:1499},{...r,quantity:21},{...r,basis:"gross"},{...r,dimensions:"6 cm"},{...r,evidence:{...r.evidence,quote:r.evidence.quote.replace("75","76")}},{...r,evidence:{...r.evidence,sourceUrl:"https://other.example/offer"}},{...r,evidence:{...r.evidence,sourceUrl:null}},{...r,evidence:{...r.evidence,sourceDay:"2027-01-01"}}]){
  expect(appendMarketRate(empty,{rate:bad,confirmed:true},c,anchors,[],id(11),actor,now)).toBeNull();
 }
 expect(appendMarketRate(book,{rate:r,confirmed:true},c,anchors,[],id(12),actor,now)).toBeNull();
 const v=revokeMarketRate(book,id(10),"Błąd źródła",id(11),actor,now)!;expect(activeMarketRates(v)).toEqual([]);
 expect(appendMarketRate(v,{rate:r,confirmed:true},c,anchors,[],id(12),actor,now)?.events).toHaveLength(3);
});
test("exact document excerpt version, no stale selection or revision",()=>{
 const r=fixture(),doc:MarketRateDoc={id:id(22),title:"Opublikowana oferta",version:1,source_url:"https://platformazakupowa.pl/offer/123",content_excerpt:r.evidence.quote};
 const rr={...r,evidence:{...r.evidence,sourceUrl:doc.source_url!,documentId:doc.id,documentVersion:doc.version}};
 expect(appendMarketRate(empty,{rate:rr,confirmed:true},c,anchors,[doc],id(10),actor,now)).not.toBeNull();
 expect(rateCurrent(rr,c,anchors,[doc,{...doc,id:id(23),version:2}])).toBe(false);expect(rateCurrent(rr,c,anchors,[{...doc,content_excerpt:"inna treść"}])).toBe(false);
 expect(marketRateAnchors({...c,source_revision_published_at:"2026-12-20T10:00:00Z"},[o],[],now)).toEqual([]);
 expect(marketRateAnchors(c,[o,{...o,id:id(24)}],[],now)).toEqual([]);
});
test("strict like-for-like samples only; no mixed basis, scope, technology or duplicate positions",()=>{
 const r=fixture(),a1=activeMarketRates(bind(r))[0],a2=activeMarketRates(bind(fixture(90,1800),12))[0];const secondUrl="https://platformazakupowa.pl/transakcja/234567";a2.rate={...a2.rate,caseRef:"ZP.TEST2/26",anchor:{...a2.rate.anchor,sourceUrl:secondUrl},evidence:{...a2.rate.evidence,sourceUrl:secondUrl,quote:a2.rate.evidence.quote.replace("ZP.TEST/26","ZP.TEST2/26")}};const rows=[{caseId:c.id,title:c.title,record:a1},{caseId:id(20),title:"Inna sprawa",record:a2}];
 expect(compareUnitRates(r,rows,false)).toMatchObject({matched:2,distinctCases:2,stats:{min:75,median:82.5,max:90},partial:false});
 for(const change of [{basis:"gross"},{coverage:"materials_labor"},{dimensions:"6 cm"},{scope:"Bez podsypki"},{material:"Granit"},{unit:"mb"}])expect(comparableRateKey({...r,...change} as MarketRate)).not.toBe(comparableRateKey(r));
 expect(compareUnitRates(r,[...rows,{...rows[0],caseId:id(40)}],false)).toMatchObject({matched:1,partial:true,stats:null});
 expect(compareUnitRates(r,[...rows,rows[0]],false)).toMatchObject({matched:1,partial:true,stats:null});
 expect(compareUnitRates(r,rows,true).stats).toBeNull();
 expect(compareUnitRates({...r,basis:"unknown"},rows,false)).toMatchObject({matched:0,stats:null});
});
