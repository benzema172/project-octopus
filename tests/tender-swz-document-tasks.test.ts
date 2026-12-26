import {describe,it,expect} from "vitest";
import {generateSwzCandidates,buildSwzTaskBook,readSwzTaskBook,selectionFor,swzBookCurrent,SWZ_TASK_KEY,type SwzDoc} from "../lib/tenders/swz-document-tasks";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const ts="2026-12-26T01:00:00Z",deadline="2027-01-05T08:00:00.000Z",actor=id(99);
const doc=(n:number,title:string,version:number,content_excerpt:string):SwzDoc=>({id:id(n),title,version,created_at:ts,content_excerpt,source_url:"https://example.test"});
const header="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\n";
const docs=[doc(1,"SWZ.pdf",1,"Do oferty należy dołączyć pełnomocnictwo."),doc(2,"SWZ.pdf",2,header+"[Strona 3]\nDo oferty należy dołączyć formularz ofertowy.\n[Strona 4]\nNa wezwanie wykonawca składa wykaz robót.\n[Strona 5]\nJeżeli dotyczy, do oferty należy dołączyć pełnomocnictwo.\n[Strona 6]\nDo oferty nie należy dołączać kosztorysu ofertowego.\n[Strona 7]\nWraz z ofertą należy złożyć certyfikat zgodności produktu."),doc(3,"Projekt.pdf",1,"Do oferty należy dołączyć polisę OC.")];
describe("wykaz dokumentów SWZ",()=>{
 it("extracts only exact latest SWZ/clarifications with page, offset and negative/conditional review",()=>{
  const g=generateSwzCandidates(docs);expect(g.sourceDocs).toBe(1);expect(g.candidates.map(c=>[c.kind,c.stage,c.source.pageLabel])).toEqual([["offer_form","offer",3],["works","request",4],["power","review",5],["estimate","review",6],["other","offer",7]]);
  for(const c of g.candidates){expect(c.source.documentId).toBe(id(2));expect(docs[1].content_excerpt!.slice(c.source.offset,c.source.offset+c.source.quote.length)).toBe(c.source.quote);}
  expect(generateSwzCandidates([...docs,doc(4,"SWZ.pdf",2,"Z ofertą należy złożyć JEDZ")]).candidates).toHaveLength(0);
  expect(generateSwzCandidates([...docs,doc(4,"SWZ.pdf",2,"x")]).ambiguousDocs).toBe(1);
  expect(generateSwzCandidates([doc(5,"Wyjaśnienia SWZ.pdf",1,"Wraz z ofertą należy złożyć JEDZ oraz pełnomocnictwo na wezwanie.")]).candidates.every(c=>c.stage==="review")).toBe(true);
  expect(generateSwzCandidates([doc(6,"SWZ.pdf",1,"x".repeat(18000))]).partial).toBe(true);
 });
 it("rebuilds authoritative exact source server-side and guards version, date, label, stage, duplicate and membership shape",()=>{
  const g=generateSwzCandidates(docs),c=g.candidates[0],d=g.candidates[1],other=g.candidates[4];
  const tasks=[{...selectionFor(c,null,false),assignee:id(98),internalDue:"2027-01-04",status:"ready"},{...selectionFor(d,null,false)},{...selectionFor(other,null,false),label:"Certyfikat produktu"}];
  const payload={documentKey:g.documentKey,offerAnchor:deadline,confirmed:true,tasks};
  const book=buildSwzTaskBook(payload,docs,deadline,actor,ts);expect(book?.tasks[0]).toMatchObject({source:c.source,status:"ready",assignee:id(98),stage:"offer"});
  expect(readSwzTaskBook({[SWZ_TASK_KEY]:book})).toEqual(book);
  for(const invalid of [{...payload,confirmed:false},{...payload,offerAnchor:null},{...payload,documentKey:"[]"},{...payload,tasks:[tasks[0],tasks[0]]},{...payload,tasks:[{...tasks[0],id:"forged"}]},{...payload,tasks:[{...tasks[0],label:"Inny dokument"}]},{...payload,tasks:[{...tasks[0],internalDue:"2027-01-06"}]},{...payload,tasks:[{...tasks[0],stage:"review"}]},{...payload,tasks:[{...tasks[0],assignee:"not-member"}]},{...payload,tasks:[{...tasks[0],source:c.source}]}])expect(buildSwzTaskBook(invalid,docs,deadline,actor,ts)).toBeNull();
  expect(buildSwzTaskBook(payload,[...docs,doc(4,"SWZ.pdf",3,"Do oferty należy dołączyć JEDZ.")],deadline,actor,ts)).toBeNull();
  expect(buildSwzTaskBook(payload,docs,"2027-01-06T08:00:00Z",actor,ts)).toBeNull();
  expect(swzBookCurrent(book,g.documentKey,deadline)).toBe(true);
  expect(swzBookCurrent(book,g.documentKey,null)).toBe(false);
  expect(selectionFor(c,book,false).status).toBe("review");
 });
 it("uses Warsaw civil date for offer deadline, unknown date not guessed; bounded doc set fail closed",()=>{
  const g=generateSwzCandidates(docs),task={...selectionFor(g.candidates[0],null,false),internalDue:"2027-01-05"};
  const late="2027-01-04T23:30:00.000Z";expect(buildSwzTaskBook({documentKey:g.documentKey,offerAnchor:late,confirmed:true,tasks:[task]},docs,late,actor,ts)).not.toBeNull();
  expect(buildSwzTaskBook({documentKey:g.documentKey,offerAnchor:null,confirmed:true,tasks:[task]},docs,null,actor,ts)?.offerAnchor).toBeNull();
  const many=Array.from({length:75},(_,i)=>doc(i+1,"SWZ "+i,1,"Do oferty należy złożyć formularz ofertowy."));
  expect(generateSwzCandidates(many).documentKey).toBeNull();
 });
});
