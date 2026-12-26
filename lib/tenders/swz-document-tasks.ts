import {chatDocumentVersion,type ChatDocument} from "./document-chat";
import {collectLocalDocumentPassages,type LocalDocumentPassage} from "./local-document-semantic";
import {packageType} from "./document-inventory";
import {projectDocumentKey,projectLinkUuid,type DocVersion} from "./reviewed-project-links";
import {knownDate,validAssignee} from "./preparation-tasks";
import {validPurchaseDate} from "./material-purchase-basis";

export const SWZ_TASK_KEY="swz_document_tasks",SWZ_TASK_LIMIT=30,SWZ_CANDIDATE_LIMIT=100;
export const SWZ_STAGES={offer:"Z ofertą",request:"Na wezwanie",contract:"Przed podpisaniem umowy",review:"Etap nieustalony"} as const;
export type SwzStage=keyof typeof SWZ_STAGES;
export const SWZ_STATUSES={open:"Do przygotowania",review:"Do weryfikacji",ready:"Przygotowano"} as const;
type SwzStatus=keyof typeof SWZ_STATUSES;
const norm=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase("pl-PL").replace(/ł/g,"l");
const titleNorm=(s:string)=>norm(s).replace(/\s+/gu," ").trim();
const definitions=[
 ["offer_form","Formularz ofertowy",/\bformularz\w* (?:ofert\w*|cenow\w*)\b/],
 ["jedz","JEDZ / ESPD",/\bjedz\b|\bespd\b|\bjednolit\w+ europejsk\w+ dokument\w+ zamowien\w*/],
 ["statement125","Oświadczenie art. 125",/\boswiadcze\w*[^.;\n]{0,80}\bart\.?\s*125\b/],
 ["power","Pełnomocnictwo",/\bpelnomocnictw\w*/],
 ["works","Wykaz robót",/\bwykaz\w* robot\w*/],
 ["references","Referencje / dowody wykonania",/\breferencj\w*|\bdowod\w*[^.;\n]{0,40}\bnalezyt\w* wykonani\w*/],
 ["personnel","Wykaz osób",/\bwykaz\w* osob\b/],
 ["insurance","Polisa OC",/\bpolis\w*\s*(?:oc\b|ubezpieczen\w*)|\bubezpieczeni\w* odpowiedzialnosci cywilnej/],
 ["registry","Odpis KRS / CEIDG",/\b(?:odpis\w*|informacj\w*|wydruk\w*)[^.;\n]{0,35}\b(?:krs|ceidg)\b/],
 ["criminal","Informacja KRK",/\b(?:krk|krajow\w* rejestr\w* karn\w*)\b/],
 ["tax","Zaświadczenie podatkowe",/\bzaswiadcze\w*[^.;\n]{0,80}\b(?:urzed\w* skarbow\w*|podatk\w*)/],
 ["social","Zaświadczenie ZUS / KRUS",/\bzaswiadcze\w*[^.;\n]{0,80}\b(?:zus|krus)\b/],
 ["bid_security","Dowód wniesienia wadium",/\b(?:dowod\w*|potwierdzeni\w*|dokument\w*|gwarancj\w*|poreczeni\w*)[^.;\n]{0,45}\bwadium\b/],
 ["estimate","Kosztorys ofertowy",/\bkosztorys\w* ofertow\w*\b/],
 ["resource","Zobowiązanie podmiotu",/\bzobowiazani\w* podmiot\w*/],
 ["capital","Oświadczenie grupy kapitałowej",/\boswiadcze\w*[^.;\n]{0,80}\bgrup\w* kapitalow\w*/],
 ["subject","Przedmiotowe środki dowodowe",/\bprzedmiotow\w* srodk\w* dowodow\w*/],
 ["sanctions","Oświadczenie sankcyjne",/\boswiadcze\w*[^.;\n]{0,75}\b(?:sankcj\w*|art\.?\s*7\b)/],
] as const;
export type SwzKind=typeof definitions[number][0]|"other";
const labels=Object.fromEntries(definitions.map(([k,label])=>[k,label])) as Record<Exclude<SwzKind,"other">,string>;
type Source={documentId:string;title:string;version:number;quote:string;offset:number;pageLabel:number|null};
export type SwzCandidate={id:string;kind:SwzKind;label:string;stage:SwzStage;source:Source;ambiguous:boolean};
export type SwzDoc=ChatDocument&DocVersion;
export type SwzTask={id:string;kind:SwzKind;label:string;stage:SwzStage;source:Source;assignee:string|null;internalDue:string|null;status:SwzStatus};
export type SwzTaskBook={schema:1;documentKey:string;offerAnchor:string|null;recordedAt:string;recordedBy:string;tasks:SwzTask[]};
export type SwzSelection={id:string;label:string;stage:SwzStage;assignee:string|null;internalDue:string|null;status:SwzStatus};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const txt=(x:unknown,min:number,max:number):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(x);
const int=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const stageOk=(x:unknown):x is SwzStage=>typeof x==="string"&&Object.hasOwn(SWZ_STAGES,x);
const statusOk=(x:unknown):x is SwzStatus=>typeof x==="string"&&Object.hasOwn(SWZ_STATUSES,x);
const kindOk=(x:unknown):x is SwzKind=>x==="other"||typeof x==="string"&&Object.hasOwn(labels,x);
const keyOk=(x:unknown):x is string=>typeof x==="string"&&x.length<=16000&&x.startsWith("[")&&x.endsWith("]");
const idFor=(s:Source,kind:SwzKind)=>s.documentId+":"+s.offset+":"+kind;
const sourceOf=(p:LocalDocumentPassage):Source|null=>p.version!==null?{documentId:p.documentId,title:p.title,version:p.version,quote:p.quote,offset:p.offset,pageLabel:p.pageLabel??null}:null;
/** A conservative cue, not a legal determination: the human confirms the whole requirement. */
function classify(q:string):{stage:SwzStage;ambiguous:boolean}{
 const s=norm(q);const bid=/\b(?:wraz z oferta|do oferty|z oferta|przy skladaniu ofert\w*)\b/.test(s);
 const request=/\b(?:na wezwanie|po wezwaniu|wezwie|wezwania|wezwan\w+ wykonawce)\b/.test(s);
 const contract=/\b(?:przed (?:zawarciem|podpisaniem) umowy|do dnia podpisania umowy)\b/.test(s);
 const negative=/\b(?:nie\s+(?:wymaga|wymagane|nalezy|sklada|dolacza|musi|jest wymagane|dotyczy|przewiduje)|odstepuje|rezygnuje|wykre(s|ś)la|uchyla)\b/.test(s);
 const conditional=/\b(?:jezeli|jesli|w przypadku|warunkowo|o ile|chyba ze|lub|alternatywnie)\b/.test(s);
 const obligation=/\b(?:nalezy|musi|zobowiazany|wymaga|wymagane|sklada|przedklada|zalacza|dolacza|zalaczyc|dolaczyc|zlozyc|przedlozyc|dostarczyc|wezwie)\b/.test(s);
 const ambiguous=negative||conditional||!obligation||Number(bid)+Number(request)+Number(contract)!==1;
 return {stage:ambiguous?"review":bid?"offer":request?"request":"contract",ambiguous};
}
export function generateSwzCandidates(documents:readonly SwzDoc[]){
 const key=projectDocumentKey(documents);
 const groups=new Map<string,SwzDoc[]>();for(const d of documents.slice(0,75)){const k=titleNorm(d.title);groups.set(k,[...(groups.get(k)??[]),d]);}
 const selected:SwzDoc[]=[];let ambiguousDocs=0,sourceDocs=0;
 for(const list of groups.values()){
  if(!list.some(d=>["swz","clarifications"].includes(packageType(d.title)??"")))continue;
  sourceDocs++;const numbers=list.map(chatDocumentVersion);
  if(numbers.some(v=>v===null)||new Set(numbers).size!==numbers.length||new Set(list.map(d=>d.id)).size!==list.length){ambiguousDocs++;continue;}
  const max=Math.max(...numbers as number[]),d=list.find(d=>chatDocumentVersion(d)===max)!;
  if(["swz","clarifications"].includes(packageType(d.title)??""))selected.push(d);
 }
 selected.sort((a,b)=>a.id.localeCompare(b.id));
 const extraction=collectLocalDocumentPassages(selected),{passages}=extraction;
 const truncated=selected.filter(d=>(d.content_excerpt?.length??0)>=18000||/skrocon|obciet|limit\w* odczytu/.test(norm((d.content_excerpt??"").split("\n")[0]))).length;
 const coverage={...extraction.coverage,truncated:Math.max(extraction.coverage.truncated,truncated)};
 const all:SwzCandidate[]=[];const seen=new Set<string>();
 for(const p of passages){
  const source=sourceOf(p);if(!source||!projectLinkUuid(source.documentId)||!txt(source.quote,5,400))continue;
  const q=norm(p.quote),matches=definitions.filter(([, ,rx])=>rx.test(q));
  // A custom attachment can be selected from a requirement-bearing passage even if the category is not recognized.
  const unknown=matches.length===0&&/\b(?:zalacznik\w*|formularz\w*|oswiadcze\w*|dokument\w*|zaswiadcze\w*|wykaz\w*|certyfikat\w*|deklaracj\w*|atest\w*|uprawnieni\w*)\b/.test(q)&&(/\b(?:nalezy|musi|wymag\w*|sklada|dolaczyc|zalaczyc|zlozyc|przedlozyc|wezwan\w*)\b/.test(q)||/^\s*(?:[-•]|\d+[.)]|[a-z]\))\s+/m.test(q));
  const items=matches.length?matches.map(([kind,label])=>({kind,label})):unknown?[{kind:"other" as const,label:"Inny dokument – nazwij"}]:[];
  for(const item of items){const id=idFor(source,item.kind);if(seen.has(id))continue;seen.add(id);const cue=items.length>1?{stage:"review" as const,ambiguous:true}:classify(p.quote);all.push({...item,id,source,...cue});}
 }
 return {documentKey:key,candidates:all.slice(0,SWZ_CANDIDATE_LIMIT),omitted:Math.max(0,all.length-SWZ_CANDIDATE_LIMIT),ambiguousDocs,sourceDocs,coverage,partial:!key||sourceDocs===0||ambiguousDocs>0||coverage.truncated>0||coverage.passageLimitReached||coverage.readable<selected.length||all.length>SWZ_CANDIDATE_LIMIT};
}
function parseSource(x:unknown):Source|null{
 if(!object(x)||!exact(x,["documentId","title","version","quote","offset","pageLabel"])||!projectLinkUuid(x.documentId)||!txt(x.title,1,250)||!int(x.version,0,1e9)||!txt(x.quote,5,400)||!int(x.offset,0,20000)||!(x.pageLabel===null||int(x.pageLabel,1,200)))return null;
 return {documentId:x.documentId,title:x.title,version:x.version,quote:x.quote,offset:x.offset,pageLabel:x.pageLabel};
}
function parseSelection(raw:unknown):SwzSelection|null{
 if(!object(raw)||!exact(raw,["id","label","stage","assignee","internalDue","status"])||!txt(raw.id,1,100)||!txt(raw.label,3,150)||!stageOk(raw.stage)||!statusOk(raw.status)||raw.stage==="review"&&raw.status==="ready"||!(raw.assignee===null||validAssignee(raw.assignee))||!(raw.internalDue===null||validPurchaseDate(raw.internalDue)))return null;
 return {id:raw.id,label:raw.label.trim(),stage:raw.stage,assignee:raw.assignee,internalDue:raw.internalDue,status:raw.status};
}
export function parseSwzTaskBook(raw:unknown):SwzTaskBook|null{
 if(!object(raw)||!exact(raw,["schema","documentKey","offerAnchor","recordedAt","recordedBy","tasks"])||raw.schema!==1||!keyOk(raw.documentKey)||!(raw.offerAnchor===null||typeof raw.offerAnchor==="string"&&knownDate(raw.offerAnchor)===raw.offerAnchor)||!txt(raw.recordedAt,1,40)||!Number.isFinite(Date.parse(raw.recordedAt))||!projectLinkUuid(raw.recordedBy)||!Array.isArray(raw.tasks)||raw.tasks.length>SWZ_TASK_LIMIT)return null;
 const tasks:SwzTask[]=[],ids=new Set<string>();
 for(const r of raw.tasks){if(!object(r)||!exact(r,["id","label","stage","assignee","internalDue","status","kind","source"])||!kindOk(r.kind))return null;
  const s=parseSource(r.source),selection=parseSelection({id:r.id,label:r.label,stage:r.stage,assignee:r.assignee,internalDue:r.internalDue,status:r.status});
  if(!s||!selection||selection.id!==idFor(s,r.kind)||ids.has(selection.id)||r.kind!=="other"&&selection.label!==labels[r.kind])return null;
  ids.add(selection.id);tasks.push({...selection,kind:r.kind,source:s});
 }
 return {schema:1,documentKey:raw.documentKey,offerAnchor:raw.offerAnchor,recordedAt:raw.recordedAt,recordedBy:raw.recordedBy,tasks};
}
export function readSwzTaskBook(checklist:unknown){return object(checklist)?parseSwzTaskBook(checklist[SWZ_TASK_KEY]):null;}
export function swzBookCurrent(book:SwzTaskBook|null,key:string|null,deadline:unknown){
 return !!book&&key!==null&&book.documentKey===key&&book.offerAnchor===knownDate(deadline);
}
const localDate=(s:string)=>{const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(s));return ["year","month","day"].map(k=>p.find(x=>x.type===k)?.value).join("-");};
export function buildSwzTaskBook(raw:unknown,docs:readonly SwzDoc[],deadline:unknown,actor:string,at:string):SwzTaskBook|null{
 if(!object(raw)||!exact(raw,["documentKey","offerAnchor","confirmed","tasks"])||raw.confirmed!==true||!Array.isArray(raw.tasks)||raw.tasks.length>SWZ_TASK_LIMIT||!projectLinkUuid(actor))return null;
 const generated=generateSwzCandidates(docs),anchor=knownDate(deadline);
 if(!generated.documentKey||raw.documentKey!==generated.documentKey||raw.offerAnchor!==anchor)return null;
 const tasks:SwzTask[]=[],ids=new Set<string>();
 for(const v of raw.tasks){
  const r=parseSelection(v),c=r&&generated.candidates.find(c=>c.id===r.id);
  if(!r||!c||ids.has(r.id)||c.kind!=="other"&&c.label!==r.label||r.stage==="offer"&&anchor&&r.internalDue&&r.internalDue>localDate(anchor))return null;
  ids.add(r.id);tasks.push({...r,kind:c.kind,source:c.source});
 }
 return parseSwzTaskBook({schema:1,documentKey:generated.documentKey,offerAnchor:anchor,recordedAt:at,recordedBy:actor,tasks});
}
export function selectionFor(c:SwzCandidate,prior:SwzTaskBook|null,current:boolean):SwzSelection{
 const task=prior?.tasks.find(t=>t.id===c.id&&JSON.stringify(t.source)===JSON.stringify(c.source));
 return task?{id:task.id,label:task.label,stage:task.stage,assignee:task.assignee,internalDue:task.internalDue,status:current?task.status:"review"}:
 {id:c.id,label:c.kind==="other"?"":c.label,stage:c.stage,assignee:null,internalDue:null,status:"open"};
}
