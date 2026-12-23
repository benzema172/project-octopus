export type ReviewQuestion = {id:string; title?:string|null; body:string; status:string; version:number; document_id?:string|null};
export type QuestionCategory="technical"|"formal"|"contract"|"mixed"|"other";
export const QUESTION_CATEGORIES:Record<QuestionCategory,string>={technical:"Techniczne",formal:"Formalne",contract:"Umowne",mixed:"Wielowątkowe",other:"Do sklasyfikowania"};
const editable = new Set(["draft","proposed","manual"]);
const fold = (s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const exact = (s:string)=>s.normalize("NFC").toLocaleLowerCase("pl-PL").replace(/\s+/gu," ").trim();
const themes = {
 technical: /\b(?:projekt\p{L}*|przedmiar\p{L}*|rysun\p{L}*|instalacj\p{L}*|rurociag\p{L}*|kanal\p{L}*|material\p{L}*|wykop\p{L}*|urzadzen\p{L}*|srednic\p{L}*|stwi(?:or|orb)\b|technicz\p{L}*|posadowien\p{L}*|nawierzchni\p{L}*|zageszcz\p{L}*|wentylacj\p{L}*|obmiar\p{L}*)\b/u,
 formal: /\b(?:wadium|referencj\p{L}*|pelno[mn]ocnictw\p{L}*|podpis\p{L}*|uprawnien\p{L}*|odrzuc\p{L}*|zalacznik\p{L}*\s+(?:do\s+oferty)|termin\p{L}*\s+(?:skladania|otwarcia|zwiazania)\s+ofert\p{L}*|jedz|kryteri\p{L}*\s+ocen\p{L}*)\b/u,
 contract: /\b(?:umow\p{L}*|platnos\p{L}*|wynagrodzen\p{L}*|kar\p{L}*\s+umown\p{L}*|gwarancj\p{L}*|rekojmi\p{L}*|waloryzacj\p{L}*|odbi[oó]r\p{L}*|termin\p{L}*\s+(?:realizacji|wykonania)|robot\p{L}*\s+dodatkow\p{L}*)\b/u
};
export function questionCategory(q:ReviewQuestion):QuestionCategory {
 const text=fold([q.title,q.body].filter(Boolean).join(" ").slice(0,12000));
 const found=(Object.keys(themes) as (keyof typeof themes)[]).filter(key=>themes[key].test(text));
 return found.length>1?"mixed":found[0]??"other";
}
const stop=new Set(["czy","prosimy","prosze","zamawiajacy","zamawiajacego","o","na","w","z","ze","do","i","oraz","sie","jest","sa","bedzie","nalezy","potwierdzenie","potwierdzic","wyjasnienie","wyjasnic","wskazanie","wskazac","tego","dla","jak","pod"]);
const tokens=(s:string)=>new Set((fold(s).match(/[\p{L}\d]+/gu)??[]).filter(x=>x.length>=3&&!stop.has(x)).slice(0,1000));
const numeric=(s:string)=>(s.match(/\d+(?:[.,:/-]\d+)*/gu)??[]).join("|");
const polarity=(s:string)=>(fold(s).match(/\b(?:nie|bez|wyklucz\p{L}*|zakaz\p{L}*|niedopuszcz\p{L}*)\b/gu)??[]).join("|");
export type QuestionPair={left:ReviewQuestion;right:ReviewQuestion;kind:"exact"|"similar";similarity:number};
export function reviewQuestions(questions:readonly ReviewQuestion[]){
 const rows=questions.slice(0,150);
 const drafts=rows.filter(q=>editable.has(q.status));
 const prepared=drafts.map(q=>({q,key:exact(q.body),words:tokens(q.body),numbers:numeric(q.body),polarity:polarity(q.body)}));
 const pairs:QuestionPair[]=[];
 for(let i=0;i<prepared.length;i++)for(let j=i+1;j<prepared.length;j++){
  const a=prepared[i],b=prepared[j];
  if(a.q.id===b.q.id||!a.key||!b.key)continue;
  if(a.key===b.key){pairs.push({left:a.q,right:b.q,kind:"exact",similarity:1});continue;}
  if(a.numbers!==b.numbers||a.polarity!==b.polarity||Math.min(a.words.size,b.words.size)<6)continue;
  const overlap=[...a.words].filter(x=>b.words.has(x)).length;
  const score=overlap/(a.words.size+b.words.size-overlap);
  if(score>=0.82)pairs.push({left:a.q,right:b.q,kind:"similar",similarity:score});
 }
 pairs.sort((a,b)=>b.similarity-a.similarity);
 const groups=(Object.keys(QUESTION_CATEGORIES) as QuestionCategory[]).map(category=>({category,questions:rows.filter(q=>questionCategory(q)===category)})).filter(g=>g.questions.length);
 return {groups,pairs:pairs.slice(0,30),pairCount:pairs.length,draftCount:drafts.length,reviewedCount:rows.length,capped:questions.length>=150};
}
