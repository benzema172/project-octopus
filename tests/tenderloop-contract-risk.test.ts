import {test,expect} from "vitest";
import {reviewContract} from "../lib/tenders/contract-risk";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import TenderContractRisk from "../components/company/TenderContractRisk";
const text="Kary umowne: 0,5% wynagrodzenia brutto za każdy dzień zwłoki; Łączna wysokość kar 20%. Termin płatności faktury 30 dni. Gwarancja 60 miesięcy. Roboty dodatkowe wymagają aneksu. Odbiór potwierdza protokół odbioru. Termin realizacji 31.12.2027.";
const d={id:"a",title:"Projekt umowy",version:2,source_url:"https://urzad.example/umowa",content_excerpt:text};
test("source-linked excerpts and numeric mentions for all six categories",()=>{
 const r=reviewContract([d]);expect(r.readableCount).toBe(1);
 for(const rows of Object.values(r.categories).slice(0,6)){expect(rows.length).toBeGreaterThan(0);for(const e of rows){expect(text.slice(e.start,e.end)).toBe(e.excerpt);expect(e.sourceUrl).toBe(d.source_url);expect(e.version).toBe(2);}}
 expect(r.categories.penalties.flatMap(x=>x.indicators)).toContain("0,5%");
 expect(r.categories.payment.flatMap(x=>x.indicators)).toContain("30 dni");
 expect(r.categories.warranty.flatMap(x=>x.indicators)).toContain("60 miesięcy");
 expect(r.categories.deadlines.flatMap(x=>x.indicators)).toContain("31.12.2027");
});
test("no invented values; irrelevant title or missing text never implies absence",()=>{
 const r=reviewContract([{...d,title:"Przedmiar"},{...d,title:"SWZ",content_excerpt:null}]);expect(r.excludedCount).toBe(1);expect(r.skippedCount).toBe(1);expect(r.categories.penalties).toEqual([]);
 const html=renderToStaticMarkup(createElement(TenderContractRisk,{documents:[{...d,content_excerpt:"Wykonawca składa fakturę."}]}));expect(html).toContain("brak danych w wyciągach");expect(html).toContain("Nie oznacza");expect(html).not.toContain("30 dni");
});
test("latest numbered revision only; ambiguity is disclosed and unsafe link omitted",()=>{
 const r=reviewContract([{...d,id:"old",version:1,content_excerpt:"Kary umowne 30%."},d]);expect(r.olderCount).toBe(1);expect(r.categories.penalties.every(x=>x.documentId==="a")).toBe(true);
 const u=reviewContract([d,{...d,id:"unknown",source_url:"javascript:alert(1)",version:null}]);expect(u.ambiguousTitles).toEqual(["Projekt umowy"]);expect(u.categories.penalties).toEqual([]);expect(u.partial).toBe(true);
});
test("caps expose truncated categories, oversized excerpts instead of false coverage",()=>{
 const r=reviewContract([{...d,content_excerpt:Array.from({length:20},(_,i)=>"Kary umowne: "+i+"%.").join(" ")},{...d,title:"SWZ",content_excerpt:"x".repeat(20001)}]);expect(r.categories.penalties).toHaveLength(12);expect(r.limited).toContain("penalties");expect(r.skippedCount).toBe(1);
});
test("distinct contextual signals retain exact wording and currencies; no inferred risk",()=>{
 const content="Kary umowne: 0,5% wynagrodzenia brutto za każdy dzień zwłoki; Łączna wysokość kar 20%. Nie przewiduje waloryzacji wynagrodzenia. Zamawiający może odstąpić od umowy. Zabezpieczenie należytego wykonania umowy: 5%. Wykonawca otrzymuje zapłatę po odbiorze. Roboty dodatkowe wymagają aneksu, bez dodatkowego wynagrodzenia.";
 const r=reviewContract([{...d,content_excerpt:content}],{total:1,partial:false});
 expect(r.categories.penalties.flatMap(e=>e.signals)).toEqual(expect.arrayContaining(["Naliczanie dzienne","Limit łączny wskazany"]));
 expect(r.categories.indexation[0].signals).toContain("Wyłączenie waloryzacji");
 expect(r.categories.termination[0].signals).toContain("Odstąpienie jednostronne");
 expect(r.categories.security[0].indicators).toContain("5%");
 expect(r.categories.payment[0].signals).toContain("Zależność zapłaty od odbioru");
 expect(r.categories.extra[0].signals).toContain("Ograniczenie dodatkowej zapłaty");
 for(const e of Object.values(r.categories).flat())expect(content.slice(e.start,e.end)).toBe(e.excerpt);
});
test("rejects bidder requests, older and historical blocks, preserves exact official answer",()=>{
 const c="Przed zmianą:\nKary umowne: 30%.\nPo zmianie:\nKary umowne: 20%.\nPytanie nr 1:\nKary umowne: 5%.\nOdpowiedź nr 1: Kary umowne: 10%.";
 const r=reviewContract([{...d,title:"Wyjaśnienia SWZ nr 2",content_excerpt:c}],{total:3,partial:true});
 expect(r.categories.penalties.map(x=>x.excerpt)).toEqual(["Kary umowne: 20%.","Kary umowne: 10%."]);expect(r.historyPartial).toBe(true);
 for(const e of r.categories.penalties){expect(c.slice(e.start,e.end)).toBe(e.excerpt);expect(e.role).toBe("clarification");}
});
test("current revision normalized, unsafe source and page uncertainty disclosed",()=>{
 const c="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; PDF]\n[Strona 4]\nKary umowne: 20%.";
 const r=reviewContract([{...d,title:"  Projekt umowy.pdf ",version:1,content_excerpt:"Kary umowne: 99%."},{...d,id:"new",title:"Projekt umowy.pdf",content_excerpt:c,source_url:"javascript:alert(1)"}]);
 expect(r.olderCount).toBe(1);expect(r.categories.penalties).toMatchObject([{documentId:"new",page:4,sourceUrl:null,excerpt:"Kary umowne: 20%."}]);expect(r.partial).toBe(true);
});
test("does not multiply repeated clause and no hidden interpretation of missing financial terms",()=>{
 const r=reviewContract([{...d,content_excerpt:"Kary umowne. Kary umowne. Kary umowne."}]);
 expect(r.categories.penalties).toHaveLength(1);expect(r.categories.penalties[0].indicators).toEqual([]);expect(r.categories.penalties[0].signals).toEqual([]);expect(r.categories.payment).toEqual([]);
});
