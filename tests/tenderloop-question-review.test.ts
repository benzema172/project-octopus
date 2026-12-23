import {describe,it,expect} from "vitest";
import {questionCategory,reviewQuestions,type ReviewQuestion} from "../lib/tenders/question-review";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import TenderQuestionReview from "../components/company/TenderQuestionReview";
const q=(id:string,body:string,status="draft",title?:string):ReviewQuestion=>({id,body,status,title,version:1});
describe("question review",()=>{
 it("classifies conservatively by recorded text, retains mixed and unknown",()=>{
 expect(questionCategory(q("a","Czy średnica przewodu i projekt są zgodne?"))).toBe("technical");
 expect(questionCategory(q("a","Czy wystarczą referencje?"))).toBe("formal");
 expect(questionCategory(q("a","Jaki okres gwarancji?"))).toBe("contract");
 expect(questionCategory(q("a","Czy projekt odpowiada warunkom umowy?"))).toBe("mixed");
 expect(questionCategory(q("a","Prosimy o odpowiedź."))).toBe("other");
 });
 it("detects exact body despite spacing and case, excludes noneditable questions",()=>{
 const a=q("a","Czy DN 160 jest obowiązkowe?");
 const b=q("b","  czy   DN 160 jest obowiązkowe? ");
 const c=q("c",a.body,"approved");
 const r=reviewQuestions([a,b,c]);
 expect(r.pairs.map(p=>[p.left.id,p.right.id,p.kind])).toEqual([["a","b","exact"]]);
 expect(r.reviewedCount).toBe(3);expect(r.draftCount).toBe(2);
 });
 it("finds conservative lexical near match, not changed numbers or negation",()=>{
 const a=q("a","Prosimy o potwierdzenie, czy izolacja termiczna przewodu instalacji wentylacji mechanicznej spełnia wymagania projektowe grubości 50 mm.");
 const b=q("b","Czy izolacja termiczna przewodu instalacji wentylacji mechanicznej spełnia wymagania projektowe grubości 50 mm? Prosimy o odpowiedź.");
 const c=q("c",b.body.replace("50","60"));
 const d=q("d",b.body.replace("spełnia","nie spełnia"));
 expect(reviewQuestions([a,b,c,d]).pairs.map(p=>[p.left.id,p.right.id,p.kind])).toEqual([["a","b","similar"]]);
 });
 it("links only saved document with safe URL; anchor and explicit read-only semantics",()=>{
 const a={...q("a","Czy należy złożyć wadium?"),document_id:"x"};
 const b={...q("b",a.body),document_id:"y"};
 const html=renderToStaticMarkup(createElement(TenderQuestionReview,{questions:[a,b],documents:[{id:"x",title:"SWZ",version:2,source_url:"https://example.test/swz"},{id:"y",title:"Umowa",source_url:"javascript:alert(1)"}]}));
 expect(html).toContain("https://example.test/swz");
 expect(html).not.toContain("javascript:alert");
 expect(html).toContain("#tender-question-a-1");
 expect(html).toContain("nie zatwierdzam ani nie wysyłam");
 });
 it("caps displayed pairs and discloses 150-record boundary",()=>{
 const r=reviewQuestions(Array.from({length:151},(_,i)=>q(String(i),"Pytanie identyczne?")));
 expect(r.capped).toBe(true);expect(r.reviewedCount).toBe(150);
 expect(r.pairs.length).toBe(30);expect(r.pairCount).toBe(11175);
 });
});
