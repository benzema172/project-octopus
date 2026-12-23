import {test,expect} from "vitest";
import {reviewContract} from "../lib/tenders/contract-risk";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import TenderContractRisk from "../components/company/TenderContractRisk";
const text="Kary umowne: 0,5% wynagrodzenia brutto za każdy dzień zwłoki; Łączna wysokość kar 20%. Termin płatności faktury 30 dni. Gwarancja 60 miesięcy. Roboty dodatkowe wymagają aneksu. Odbiór potwierdza protokół odbioru. Termin realizacji 31.12.2027.";
const d={id:"a",title:"Projekt umowy",version:2,source_url:"https://urzad.example/umowa",content_excerpt:text};
test("source-linked excerpts and numeric mentions for all six categories",()=>{
 const r=reviewContract([d]);expect(r.readableCount).toBe(1);
 for(const rows of Object.values(r.categories)){expect(rows.length).toBeGreaterThan(0);for(const e of rows){expect(text.slice(e.start,e.end)).toBe(e.excerpt);expect(e.sourceUrl).toBe(d.source_url);expect(e.version).toBe(2);}}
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
 const u=reviewContract([d,{...d,id:"unknown",source_url:"javascript:alert(1)",version:null}]);expect(u.ambiguousTitles).toEqual(["Projekt umowy"]);expect(u.categories.penalties.filter(x=>x.documentId==="unknown").every(x=>x.sourceUrl===null)).toBe(true);
});
test("caps expose truncated categories, oversized excerpts instead of false coverage",()=>{
 const r=reviewContract([{...d,content_excerpt:"Kary umowne. ".repeat(20)},{...d,title:"SWZ",content_excerpt:"x".repeat(20001)}]);expect(r.categories.penalties).toHaveLength(12);expect(r.limited).toContain("penalties");expect(r.skippedCount).toBe(1);
});
