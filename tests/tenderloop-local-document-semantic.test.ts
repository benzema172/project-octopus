import {describe,it,expect} from "vitest";
import {collectLocalDocumentPassages,localDocumentPageAt,rankLocalDocumentCitations,LOCAL_DOCUMENT_PASSAGE_LIMIT,LOCAL_DOCUMENT_QUOTE_LIMIT,LOCAL_DOCUMENT_RESULT_LIMIT} from "../lib/tenders/local-document-semantic";
import type {ChatDocument} from "../lib/tenders/document-chat";
const sha="a".repeat(64);
const native=(body:string)=>`[Wyciąg z lokalnego pliku; SHA-256: ${sha}; odczyt natywny]\r\n${body}`;
const pdfOcr=(page=42,total=100)=>`[Wyciąg OCR: strona ${page}/${total} (z PDF); SHA-256 PDF: ${sha}; PDFium i Tesseract lokalnie (pol+eng); pewność nieustalona]\nWadium 10 000 zł.`;
const imageOcr=`[Wyciąg OCR: strona 42/100 (numer podany ręcznie); SHA-256 obrazu: ${sha}; Tesseract lokalnie (pol+eng); pewność nieustalona]\nWadium 20 000 zł.`;
describe("on-device document retrieval",()=>{
 it("selects newest exact-title versions, preserves uncertain versions, exact original contiguous quotes and offset, no unsafe link",()=>{
   const docs=[{id:"old",title:"SWZ.pdf",version:1,content_excerpt:native("[Strona 1]\nStara wersja.")},
    {id:"new",title:"SWZ.pdf",version:2,source_url:"https://example.test/notice",content_excerpt:native("[Strona 3]\r\nWarunki techniczne.\r\nWymagana polisa OC.\r\n[Strona 8]\r\nPrzedmiot zamówienia obejmuje remont.")},
    {id:"unknown",title:"SWZ.pdf",version:null,source_url:"javascript:alert(1)",content_excerpt:"Wymagany odbiór techniczny."}];
   const r=collectLocalDocumentPassages(docs);
   expect(r.coverage).toMatchObject({records:3,currentRecords:2,readable:2,representedDocuments:2,truncated:0});
   expect(r.passages.map(p=>p.documentId)).not.toContain("old");
   for(const p of r.passages){const d=docs.find(d=>d.id===p.documentId)!;expect(d.content_excerpt.slice(p.offset,p.offset+p.quote.length)).toBe(p.quote);expect(p.quote.length).toBeLessThanOrEqual(LOCAL_DOCUMENT_QUOTE_LIMIT);}
   const p=r.passages.find(p=>p.quote.includes("polisa"))!;
   expect(p).toMatchObject({pageLabel:3,version:2,sourceUrl:"https://example.test/notice"});
   expect(p.quote).toContain("\r\n");expect(p.quote).not.toContain("[Strona");
   expect(r.passages.find(p=>p.quote.includes("remont"))?.pageLabel).toBe(8);expect(r.passages.find(p=>p.documentId==="unknown")?.sourceUrl).toBeNull();
 });
 it("only labels recorded native or PDF OCR page markers, not handwritten labels and not an invalid sequence",()=>{
   const r=collectLocalDocumentPassages([
     {id:"ocr",title:"OCR PDF",content_excerpt:pdfOcr()},
     {id:"image",title:"OCR obraz",content_excerpt:imageOcr},
     {id:"manual",title:"Notatka",content_excerpt:"[Strona 12]\nWadium 1000 zł."},
     {id:"bad",title:"SWZ.pdf",content_excerpt:native("[Strona 4]\nPunkt A.\n[Strona 2]\nPunkt B.")},
     {id:"invalid",title:"OCR PDF błędny",content_excerpt:pdfOcr(150,100)},
     {id:"gemini",title:"Skan",content_excerpt:`[Wyciąg OCR strony 2/6; SHA-256 oryginału: ${sha}; Gemini]\nWadium 1200 zł.`},
   ]);
   expect(r.passages.find(p=>p.documentId==="ocr")?.pageLabel).toBe(42);
   expect(r.passages.find(p=>p.documentId==="gemini")?.pageLabel).toBe(2);
   for(const id of ["image","manual","bad","invalid"])expect(r.passages.filter(p=>p.documentId===id).every(p=>p.pageLabel===undefined)).toBe(true);
   expect(r.passages.find(p=>p.documentId==="image")?.quote).toBe("Wadium 20 000 zł.");
 });
 it("limits both passage budget and visible document count without starving later files",()=>{
   const docs:ChatDocument[]=Array.from({length:76},(_,i)=>({id:"d"+i,title:"doc"+i,content_excerpt:("Wymagania techniczne i urządzenia. Roboty ziemne i odwodnienie wykopów. ").repeat(400)}));
   const r=collectLocalDocumentPassages(docs);
   expect(r.passages).toHaveLength(LOCAL_DOCUMENT_PASSAGE_LIMIT);
   expect(r.coverage).toMatchObject({records:75,currentRecords:75,readable:75,representedDocuments:75,truncated:75,documentLimitReached:true,passageLimitReached:true,selectedPassages:LOCAL_DOCUMENT_PASSAGE_LIMIT});
   expect(new Set(r.passages.slice(0,75).map(p=>p.documentId)).size).toBe(75);
   expect(r.passages.some(p=>p.documentId==="d75")).toBe(false);
   expect(r.coverage.totalPassages).toBeGreaterThan(LOCAL_DOCUMENT_PASSAGE_LIMIT);
 });
 it("caps exact chunk length and handles surrogate pairs without guessing page numbers",()=>{
  const text="A".repeat(399)+"😀"+"B".repeat(500);
  const r=collectLocalDocumentPassages([{id:"a",title:"word",content_excerpt:text}]);
  for(const p of r.passages){expect(p.quote.length).toBeLessThanOrEqual(LOCAL_DOCUMENT_QUOTE_LIMIT);expect(text.slice(p.offset,p.offset+p.quote.length)).toBe(p.quote);expect(p.quote).not.toMatch(/[\uD800-\uDBFF]$/);}
  expect(r.passages.map(p=>p.quote).join("")).toBe(text);
 });
 it("cannot turn worker text into a new citation; scores must match original opaque passage id",()=>{
   const docs=Array.from({length:15},(_,i)=>({id:"d"+i,title:"d"+i,content_excerpt:"Warunek "+i+" jest zapisany."}));
   const r=collectLocalDocumentPassages(docs);
   const rows=r.passages.map((p,i)=>({id:p.id,score:i/20,quote:"invented"}));
   const ranked=rankLocalDocumentCitations(r,[...rows,{id:"forged",score:1},{id:r.passages[0].id,score:99},{id:r.passages[1].id,score:0.99}]);
   expect(ranked.vectorCount).toBe(15);expect(ranked.citations).toHaveLength(LOCAL_DOCUMENT_RESULT_LIMIT);
   expect(ranked.citations[0].documentId).toBe("d14");
   for(const p of ranked.citations)expect(docs.find(d=>d.id===p.documentId)?.content_excerpt).toBe(p.quote);
 });
 it("repeated identical text on the same recorded page is shown once while vectors are counted",()=>{
   const r=collectLocalDocumentPassages([{id:"d",title:"SWZ.pdf",content_excerpt:native("[Strona 2]\n"+("Identyczny warunek. ".repeat(20)+"\n").repeat(3)+"[Strona 3]\n"+"Identyczny warunek. ".repeat(20))}]);
   const rows=r.passages.map(p=>({id:p.id,score:.5}));
   const result=rankLocalDocumentCitations(r,rows);
   expect(result.vectorCount).toBe(r.passages.length);
   expect(result.distinctCount).toBeLessThan(result.vectorCount);
   expect(new Set(result.citations.map(p=>p.pageLabel))).toEqual(new Set([2,3]));
 });
 it("empty extract has no findings, duplicate record ids not counted twice",()=>{
   const d={id:"id",title:"p",content_excerpt:"   "};
   expect(collectLocalDocumentPassages([d,d]).coverage).toMatchObject({duplicateRecords:1,readable:0,currentRecords:1,selectedPassages:0});
 });
});

it("retains explicit selected physical PDF pages above page 20 and exact heading offsets",()=>{
 const text=native("PDF strona 24 – Warunki udziału\nWymagana polisa OC.\nPDF strona 25 – Personel\n[treść]\n[Strona 30]\nWadium 1000 zł.");
 const d={id:"p",title:"SWZ.pdf",content_excerpt:text};
 const rows=collectLocalDocumentPassages([d]).passages;
 expect(rows.map(p=>p.pageLabel)).toEqual([24,25,30]);
 expect(rows[0].quote).toContain("Warunki udziału");
 expect(rows.every(p=>text.slice(p.offset,p.offset+p.quote.length)===p.quote)).toBe(true);
 for(const body of ["PDF strona 24 – A\nWarunek A.\nPDF strona 23 – B\nWarunek B.","[Strona 24]\nWarunek A.\n[Strona 201]\nWarunek B.","PDF strona 25 – A\nWarunek A.\n[Strona 25]\nWarunek B."]){
  const invalid=collectLocalDocumentPassages([{...d,content_excerpt:native(body)}]).passages;
  expect(invalid.every(p=>p.pageLabel===undefined)).toBe(true);
 }
 expect(collectLocalDocumentPassages([{...d,title:"Notatka",content_excerpt:text}]).passages.every(p=>p.pageLabel===undefined)).toBe(true);
});

it("resolves exact contiguous evidence across semantic chunks but not across pages",()=>{
 const clause="Wykonawca musi wykazać doświadczenie. "+("Bardzo szczegółowy wymóg techniczny. ".repeat(11)).trim();
 const text=native("PDF strona 24 – Udział\n"+clause+"\n[Strona 30]\nWadium 1000 zł.");
 const d={id:"x",title:"SWZ.pdf",content_excerpt:text},offset=text.indexOf(clause);
 expect(localDocumentPageAt(d,offset,clause)).toBe(24);
 expect(localDocumentPageAt(d,offset+1,clause)).toBeNull();
 expect(localDocumentPageAt(d,offset,text.slice(offset))).toBeNull();
 expect(localDocumentPageAt({...d,title:"Notatka"},offset,clause)).toBeNull();
});

it("recognizes native PDF page and numbered specification clause without losing the clause",()=>{
 const text=native("PDF strona 56, pkt 6.2.1 – Inspekcja\nWymagana inspekcja kamerą.\nPDF strona 57, pkt 6.2.2 – Próby\nWymagana próba szczelności.\nPDF strona 71, pkt 9 – Dezynfekcja\nNależy wykonać płukanie.");
 const d={id:"spec",title:"STWiORB.pdf",content_excerpt:text};
 const rows=collectLocalDocumentPassages([d]).passages;
 expect(rows.map(p=>p.pageLabel)).toEqual([56,57,71]);
 expect(rows[0].quote).toContain("pkt 6.2.1 – Inspekcja");
 expect(rows.every(p=>text.slice(p.offset,p.offset+p.quote.length)===p.quote)).toBe(true);
 expect(localDocumentPageAt(d,text.indexOf("Wymagana próba szczelności."),"Wymagana próba szczelności.")).toBe(57);
 for(const malformed of ["PDF strona 57, fragment dowolny","PDF strona 0, pkt 6 – B","PDF strona 56, pkt 6 – B","[Strona 201]"]){
  const invalid=native("PDF strona 56, pkt 6.2.1 – A\nWarunek A.\n"+malformed+"\nWarunek B.");
  expect(collectLocalDocumentPassages([{...d,content_excerpt:invalid}]).passages.every(p=>p.pageLabel===undefined)).toBe(true);
 }
});
