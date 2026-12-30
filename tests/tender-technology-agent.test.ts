import {describe,it,expect} from "vitest";
import {reviewTechnologicalWorks} from "../lib/tenders/technology-agent";
import type {EstimateRow,EstimateLine} from "../lib/tenders/estimates";
const doc=(id:string,title:string,content_excerpt:string,version=1)=>({id,title,content_excerpt,version,source_url:"https://example.test/"+id});
const row=(id:string,label:string,extra:Partial<EstimateRow>={}):EstimateRow=>({id,label,unit:"m",quantity:20,source:"boq",applies_to:["full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,...extra});
const line=(r:EstimateRow,n:number):EstimateLine=>({row:r,unitCost:n/r.quantity,lineCost:n});
describe("Technology evidence in FULL cost review",()=>{
 it("extracts direct evidence even without earthworks, keeps conditional and negative separate and identifies price clues",()=>{
  const docs=[doc("p","Projekt sanitarny","Należy wykonać próbę szczelności instalacji.\nPrzeprowadzić inspekcję CCTV.\nWykonać inwentaryzację powykonawczą.\nJeżeli wymagane, zastosować szalunki.\nNie wymaga się odwadniania wykopów.\nNależy wykonać płukanie instalacji.")];
  const a=row("a","Próba szczelności"),b=row("b","Inspekcja CCTV",{pricing_state:"pending"}),c=row("c","Płukanie instalacji"),d=row("d","Inwentaryzacja powykonawcza",{applies_to:["design"]});
  const rows=[a,b,c,d],priced=[line(a,20),line(b,80),line(c,0)],original=JSON.stringify({docs,rows,priced});
  const r=reviewTechnologicalWorks(docs,rows,priced),find=(key:string)=>r.items.find(x=>x.key===key)!;
  expect(find("pressure").state).toBe("candidate");expect(find("pressure").rows[0].lineCost).toBe(20);
  expect(find("camera").state).toBe("pending");expect(find("camera").rows[0].state).toBe("pending");
  expect(find("flush").state).toBe("pending");expect(find("flush").rows[0].state).toBe("zero");
  expect(find("survey").state).toBe("no_match");expect(find("survey").rows).toEqual([]);
  expect(find("earth_support").state).toBe("context_only");expect(find("earth_support").evidence[0].strength).toBe("conditional");
  expect(find("dewatering").state).toBe("context_only");expect(find("dewatering").evidence[0].strength).toBe("negative");
  for(const item of r.items)for(const e of item.evidence)expect(docs[0].content_excerpt.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
  expect(JSON.stringify({docs,rows,priced})).toBe(original);
 });
 it("excludes historic versions, bidder questions, reference conditions and non-project documents",()=>{
  const docs=[doc("old","Projekt","Należy wykonać próbę ciśnieniową.",1),doc("new","Projekt","Wykonać geodezję.\nPytanie nr 1:\nNależy wykonać odwodnienie wykopów?",2),doc("b","Przedmiar","Wykonać pomiary elektryczne."),doc("r","Projekt branży elektrycznej","Warunki udziału: należy wykonać rozruch urządzeń.")];
  const r=reviewTechnologicalWorks(docs,[],[],{total:7,partial:true});
  expect(r.partial).toBe(true);expect(r.items.map(x=>x.key)).toEqual(["survey"]);expect(r.items[0].state).toBe("no_estimate");expect(r.items[0].evidence[0].documentId).toBe("new");
 });
 it("does not infer obligations from no documentation or ambiguous mentions",()=>{
  expect(reviewTechnologicalWorks([],[],[])).toMatchObject({items:[],partial:true,readable:0});
  const r=reviewTechnologicalWorks([doc("p","Projekt","Roboty dotyczące geodezji.\nNależy zastosować szalunki lub wykop skarpowy.\nPłukanie instalacji nie jest wymagane.")],[row("test","Geodezja")],[]);
  expect(r.items.every(x=>x.state==="context_only")).toBe(true);
 });
 it("preserves exact source page and revision when supported by local marker",()=>{
  const source="[Wyciąg z lokalnego pliku; SHA-256: "+ "a".repeat(64)+"]\n[Strona 2]\nNależy przeprowadzić próbę szczelności.";
  const r=reviewTechnologicalWorks([doc("p","Projekt.pdf",source,3)],[],[]);
  expect(r.items[0].evidence[0]).toMatchObject({documentId:"p",version:3,sourceUrl:"https://example.test/p"});
  expect(source.slice(r.items[0].evidence[0].offset,r.items[0].evidence[0].offset+r.items[0].evidence[0].quote.length)).toBe(r.items[0].evidence[0].quote);
 });
});
it("uses actual official numbered answers, never a bidder question or introductory text; scoped shoring instruction recognized",()=>{
 const docs=[doc("p","Projekt sanitarny","W miejscach uzbrojeń, przy fundamentach i ogrodzeniach wykopy zabezpieczyć szalunkami."),doc("a","Wyjaśnienia zamawiającego nr 2","Należy wykonać inspekcję CCTV.\nPYTANIE NR 11\nNależy wykonać rozruch urządzeń?\nODPOWIEDŹ NA PYTANIE NR 11\nNależy przewidzieć ewentualną konieczność odwodnienia wykopów.\nPYTANIE NR 13\nNależy wykonać geodezję?\nODPOWIEDŹ NA PYTANIE NR 13\nNależy przewidzieć zastosowanie wykopów wąskoprzestrzennych z obudową systemową.")];
 const shoring=row("b","Systemowe boksy do wykopów");
 const r=reviewTechnologicalWorks(docs,[shoring],[line(shoring,100)]);
 const support=r.items.find(x=>x.key==="earth_support");
 expect(support?.state).toBe("candidate");expect(support?.evidence.filter(e=>e.strength==="explicit")).toHaveLength(2);
 expect(r.items.find(x=>x.key==="dewatering")?.state).toBe("context_only");
 expect(r.items.some(x=>["camera","commission","survey"].includes(x.key))).toBe(false);
});
it("preserves price scope header and item as one exact citation, without inventing unconditional physical work",()=>{
 const raw="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; odczyt natywny]\nPDF strona 58, pkt 9 – Rozliczenie\nCena ryczałtowa wykonania kanalizacji deszczowej obejmuje między innymi:\n– roboty ziemne, w tym m.in.\n• przekopy kontrolne,\n• odwodnienie wykopów,\n• nie obejmuje prób szczelności,\nNowy rozdział\n• inspekcja kamerą,\n[Strona 59]\n• płukanie instalacji.";
 const r=reviewTechnologicalWorks([doc("st","STWiORB.pdf",raw)],[],[]);
 const e=r.items.find(i=>i.key==="dewatering")?.evidence[0];
 expect(e).toMatchObject({strength:"price_scope",page:58});expect(e?.quote).toContain("Cena ryczałtowa wykonania kanalizacji deszczowej");expect(raw.slice(e!.offset,e!.offset+e!.quote.length)).toBe(e!.quote);
 expect(r.items.find(i=>i.key==="dewatering")?.state).toBe("no_estimate");
 expect(r.items.find(i=>i.key==="pressure")?.evidence[0].strength).toBe("negative");
 expect(r.items.find(i=>i.key==="camera")?.state).toBe("context_only");
 expect(r.items.find(i=>i.key==="flush")?.state).toBe("context_only");
 const unrelated=raw.replace("Cena ryczałtowa wykonania kanalizacji deszczowej obejmuje między innymi:","Przykładowe roboty:");
 expect(reviewTechnologicalWorks([doc("st","STWiORB.pdf",unrelated)],[],[]).items.find(i=>i.key==="dewatering")?.state).toBe("context_only");
});
it("checks source-bound spoil haulage and disposal separately, including bundled positive rows",()=>{
 const content="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; wybrane zapisy.]\nPDF strona 14, pkt 9 – Rozliczenie\nCena ryczałtowa wykonania kanalizacji obejmuje między innymi:\n– roboty ziemne, w tym m.in.\n• przekopy kontrolne,\n• transport urobku na składowisko Wykonawcy wraz z utylizacją,\nPDF strona 15 – Inne roboty\nNależy zapewnić transport materiałów i urządzeń.";
 const docs=[doc("s","STWiORB – kanalizacja.pdf",content)];
 const both=row("both","Wykopy – transport urobku wraz z utylizacją",{quantity:12,equipment:30,transport:8,disposal:0});
 const excluded=row("materials","Transport materiałów",{transport:90});
 const design=row("design","Utylizacja gruntu",{applies_to:["design"],disposal:10});
 const v=reviewTechnologicalWorks(docs,[both,excluded,design],[line(both,456),line(excluded,100),line(design,100)]);
 const haul=v.items.find(x=>x.key==="spoil_haul"),dispose=v.items.find(x=>x.key==="spoil_disposal");
 expect(haul?.state).toBe("candidate");expect(dispose?.state).toBe("pending");expect(dispose?.rows).toMatchObject([{id:"both",state:"component_missing"}]);
 for(const x of [haul,dispose]){
  expect(x?.evidence).toHaveLength(1);const e=x!.evidence[0];
  expect(e).toMatchObject({page:14,strength:"price_scope"});expect(e.quote).toContain("Cena ryczałtowa");expect(e.quote).toContain("transport urobku");
  expect(content.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 }
 const separated=row("d","Utylizacja urobku",{other:15});
 expect(reviewTechnologicalWorks(docs,[separated],[line(separated,300)]).items.find(x=>x.key==="spoil_disposal")?.state).toBe("candidate");
 const negative=reviewTechnologicalWorks([doc("x","Projekt","Nie przewiduje się transportu urobku.\nJeśli konieczne, wykonać utylizację gruntu.\nNależy zapewnić transport materiałów.")],[],[]);
 expect(negative.items.length).toBe(2); expect(negative.items.every(x=>x.state==="context_only")).toBe(true);
});
it("keeps long price scope lists as two exact same-page citations, not a joined quote",()=>{
 const head="Cena ryczałtowa wykonania kanalizacji obejmuje między innymi:";
 const fillers=Array.from({length:7},(_,i)=>"• pozycja "+i+" wraz ze wszystkimi materiałami pomocniczymi i wykonaniem robót zgodnych z dokumentacją,").join("\n");
 const bullet="• zagęszczanie gruntu w wykopach,";
 const raw="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; wybrane zapisy ze stron 14 i 15.]\nPDF strona 14, pkt 9 – Rozliczenie\n"+head+"\n"+fillers+"\n"+bullet;
 const check=(s:string)=>reviewTechnologicalWorks([doc("x","STWiORB.pdf",s)],[],[]).items.find(x=>x.key==="compaction")!;
 const e=check(raw).evidence[0];
 expect(e).toMatchObject({strength:"price_scope",page:14,quote:bullet,priceScopeHeader:{page:14,quote:head}});
 expect(raw.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 expect(raw.slice(e.priceScopeHeader!.offset,e.priceScopeHeader!.offset+e.priceScopeHeader!.quote.length)).toBe(head);
 expect(check(raw.replace(bullet,"PDF strona 15 – Następny rozdział\n"+bullet)).state).toBe("context_only");
 expect(check(raw.replace(bullet,"Nowy rozdział\n"+bullet)).state).toBe("context_only");
 expect(check(raw.replace(bullet,"• nie przewiduje się zagęszczania gruntu w wykopach,")).evidence[0].strength).toBe("negative");
 expect(check(raw.replace(fillers,Array.from({length:13},()=> "• pozycja dodatkowa przy robotach,").join("\n"))).state).toBe("context_only");
 expect(check(raw.replace(fillers,Array.from({length:9},()=> "• "+ "x".repeat(210)+",").join("\n"))).state).toBe("context_only");
});
