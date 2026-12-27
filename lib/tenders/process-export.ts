import type {ChangeRow} from "./change-feed";
export const EXPORT_TARGETS=["crm","messenger"] as const;
export type ExportTarget=typeof EXPORT_TARGETS[number];
export const EXPORT_TARGET_LABELS={crm:"CRM",messenger:"Komunikator"} as const;
export const EXPORT_CATEGORIES=["source","clarification","market","document","internal"] as const;
export type ExportCategory=typeof EXPORT_CATEGORIES[number];
export const EXPORT_CATEGORY_LABELS={source:"Ogłoszenia",clarification:"Odpowiedzi",market:"Wyniki",document:"Dokumenty",internal:"Edycje wewnętrzne"} as const;
const TYPES={
 source:{"Zmiana ogłoszenia":"notice_revision","Uzupełniono lokalizację":"location_evidence","Zweryfikowano link":"source_evidence"},
 clarification:{"Odpowiedź zamawiającego":"clarification_recorded"},
 market:{"Informacja z otwarcia":"opening_recorded","Rozstrzygnięcie":"award_or_cancellation_recorded"},
 document:{"Zapisano dokument":"document_recorded"},
 internal:{"Edycja karty":"case_edited","Zmieniono wartość w karcie":"value_record_updated"},
} as const;
type ExportKind=typeof TYPES[keyof typeof TYPES] extends infer T?T extends Record<string,infer V>?V:never:never;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const iso=(x:unknown):x is string=>typeof x==="string"&&x.length===24&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==="string"&&UUID.test(x);
const target=(x:unknown):x is ExportTarget=>typeof x==="string"&&(EXPORT_TARGETS as readonly string[]).includes(x);
const category=(x:unknown):x is ExportCategory=>typeof x==="string"&&(EXPORT_CATEGORIES as readonly string[]).includes(x);
const sourceType=(x:unknown):x is ChangeRow["sourceType"]=>x==="scanner"||x==="recorded"||x==="internal";
export function exportKindLabel(cat:ExportCategory,kind:ExportKind){return Object.entries(TYPES[cat]).find(([,v])=>v===kind)?.[0]??"Zdarzenie";}
const matchKind=(cat:ExportCategory,kind:unknown):kind is ExportKind=>typeof kind==="string"&&Object.values(TYPES[cat]).some(v=>v===kind);
export const MAX_EXPORT_ROWS=500,MAX_EXPORT_BATCH=20,MAX_EXPORT_ATTEMPTS=10,MAX_EXPORT_SCOPES=8;
export function exportScope(userId:string,workspaceId:string){if(!uuid(userId)||!uuid(workspaceId))throw Error("Nieprawidłowy zakres lokalnego eksportu.");return userId.toLowerCase()+"/"+workspaceId.toLowerCase();}
export const scopeOk=(s:string)=>typeof s==="string"&&s.split("/").length===2&&s.split("/").every(x=>uuid(x)&&x===x.toLowerCase());
export const exportId=(t:ExportTarget,id:string)=>"tenderloop:v1:"+t+":"+id.toLowerCase();
export type ExportPayload={schema:1;id:string;target:ExportTarget;eventId:string;caseId:string;category:ExportCategory;kind:ExportKind;recordedAt:string;publishedAt:string|null;sourceType:ChangeRow["sourceType"]};
export type ExportState="queued"|"prepared"|"failed"|"delivered";
export type ExportAttempt={number:number;at:string;outcome:"prepared"|"failed"|"delivered";resolvedAt:string|null};
export type ExportEntry={payload:ExportPayload;queuedAt:string;state:ExportState;attempts:ExportAttempt[]};
export type ExportBook={schema:1;scope:string;revision:number;settings:Record<ExportTarget,ExportCategory[]>;entries:ExportEntry[]};
const initialCats:ExportCategory[]=["source","clarification","market","document"];
export const emptyExportBook=(scope:string):ExportBook=>({schema:1,scope,revision:0,settings:{crm:[...initialCats],messenger:[...initialCats]},entries:[]});
function parsePayload(raw:unknown):ExportPayload|null{
 if(!object(raw)||!exact(raw,["schema","id","target","eventId","caseId","category","kind","recordedAt","publishedAt","sourceType"])||raw.schema!==1||!target(raw.target)||!uuid(raw.eventId)||raw.eventId!==raw.eventId.toLowerCase()||!uuid(raw.caseId)||raw.caseId!==raw.caseId.toLowerCase()||raw.id!==exportId(raw.target,raw.eventId)||!category(raw.category)||!matchKind(raw.category,raw.kind)||!iso(raw.recordedAt)||!(raw.publishedAt===null||iso(raw.publishedAt))||!sourceType(raw.sourceType))return null;
 return raw as ExportPayload;
}
export function eventPayload(row:ChangeRow,t:ExportTarget):ExportPayload|null{
 if(!object(row)||!target(t)||!category(row.category)||typeof row.label!=="string"||!Object.hasOwn(TYPES[row.category],row.label)||!uuid(row.id)||!uuid(row.caseId))return null;
 const kind=(TYPES[row.category] as Record<string,ExportKind>)[row.label];
 return parsePayload({schema:1,id:exportId(t,row.id),target:t,eventId:row.id.toLowerCase(),caseId:row.caseId.toLowerCase(),category:row.category,kind,recordedAt:row.recordedAt,publishedAt:row.publishedAt,sourceType:row.sourceType});
}
const validSettings=(x:unknown):x is ExportBook["settings"]=>object(x)&&exact(x,[...EXPORT_TARGETS])&&EXPORT_TARGETS.every(t=>{const a=x[t];return Array.isArray(a)&&a.length<=EXPORT_CATEGORIES.length&&a.every(category)&&new Set(a).size===a.length;});
const state=(x:unknown):x is ExportState=>x==="queued"||x==="prepared"||x==="failed"||x==="delivered";
export function readExportBook(raw:unknown,scope:string):ExportBook|null{
 if(!scopeOk(scope)||!object(raw)||!exact(raw,["schema","scope","revision","settings","entries"])||raw.schema!==1||raw.scope!==scope||typeof raw.revision!=="number"||!Number.isSafeInteger(raw.revision)||raw.revision<0||!validSettings(raw.settings)||!Array.isArray(raw.entries)||raw.entries.length>MAX_EXPORT_ROWS)return null;
 const ids=new Set<string>();
 for(const e of raw.entries){
  if(!object(e)||!exact(e,["payload","queuedAt","state","attempts"])||!iso(e.queuedAt)||!state(e.state)||!Array.isArray(e.attempts)||e.attempts.length>MAX_EXPORT_ATTEMPTS)return null;
  const p=parsePayload(e.payload);if(!p||ids.has(p.id)||e.queuedAt<p.recordedAt)return null;ids.add(p.id);
  let prev=e.queuedAt;
  for(let i=0;i<e.attempts.length;i++){
   const a=e.attempts[i];if(!object(a)||!exact(a,["number","at","outcome","resolvedAt"])||a.number!==i+1||!iso(a.at)||a.at<prev||!["prepared","failed","delivered"].includes(String(a.outcome))||!(a.outcome==="prepared"?a.resolvedAt===null:iso(a.resolvedAt)&&a.resolvedAt>=a.at)||i<e.attempts.length-1&&a.outcome==="delivered")return null;
   prev=(a.resolvedAt??a.at) as string;
  }
  if(e.state!==(e.attempts.at(-1)?.outcome??"queued"))return null;
 }
 return raw as ExportBook;
}
const fail=(error:string)=>({ok:false as const,error});
const success=(book:ExportBook,entries=book.entries,settings=book.settings)=>({ok:true as const,book:{...book,revision:book.revision+1,entries,settings}});
export function setExportCategories(book:ExportBook,t:ExportTarget,cats:ExportCategory[]){
 if(!readExportBook(book,book.scope)||!target(t)||!Array.isArray(cats)||cats.length>EXPORT_CATEGORIES.length||!cats.every(category)||new Set(cats).size!==cats.length)return fail("Nieprawidłowe ustawienia celu.");
 return success(book,book.entries,{...book.settings,[t]:EXPORT_CATEGORIES.filter(c=>cats.includes(c))});
}
export function queueExportRows(book:ExportBook,t:ExportTarget,rows:readonly ChangeRow[],selected:readonly string[],now:string){
 if(!readExportBook(book,book.scope)||!target(t)||!iso(now)||!Array.isArray(rows)||rows.length>100||!Array.isArray(selected)||selected.length===0||selected.length>MAX_EXPORT_BATCH||selected.some(x=>!uuid(x))||new Set(selected.map(x=>x.toLowerCase())).size!==selected.length)return fail("Wybierz do 20 jednoznacznych aktualnych zdarzeń.");
 const incoming:ExportPayload[]=[];
 for(const id of selected){
  const found=rows.filter(r=>r.id===id);if(found.length!==1)return fail("Wybór nie należy już do aktualnego odczytu.");
  const p=eventPayload(found[0],t);if(!p||!book.settings[t].includes(p.category)||p.recordedAt>now)return fail("Zdarzenie nieprawidłowe lub poza ustawieniami celu.");
  const old=book.entries.find(x=>x.payload.id===p.id);
  if(old){if(JSON.stringify(old.payload)!==JSON.stringify(p))return fail("To samo zdarzenie ma sprzeczne metadane. Zachowano wcześniejszy zapis.");continue;}
  incoming.push(p);
 }
 if(!incoming.length)return {ok:true as const,book,added:0};
 if(book.entries.length+incoming.length>MAX_EXPORT_ROWS)return fail("Osiągnięto limit 500 zapisów. Nie usuwamy historii deduplikacji automatycznie.");
 return {...success(book,[...book.entries,...incoming.map(payload=>({payload,queuedAt:now,state:"queued" as const,attempts:[]}))]),added:incoming.length};
}
export function prepareExport(book:ExportBook,t:ExportTarget,ids:readonly string[],now:string){
 if(!readExportBook(book,book.scope)||!target(t)||!iso(now)||!Array.isArray(ids)||!ids.length||ids.length>MAX_EXPORT_BATCH||new Set(ids).size!==ids.length)return fail("Wybierz do 20 zapisów do przygotowania.");
 const entries=ids.map(id=>book.entries.find(e=>e.payload.id===id&&e.payload.target===t));
 if(entries.some(e=>!e||e.state==="delivered"||e.attempts.length>=MAX_EXPORT_ATTEMPTS||(e.attempts.at(-1)?.resolvedAt??e.attempts.at(-1)?.at??e.queuedAt)>now))return fail("Zapis nieaktualny, dostarczony lub osiągnął limit prób.");
 const selected=entries as ExportEntry[];
 const next=book.entries.map(e=>ids.includes(e.payload.id)?{...e,state:"prepared" as const,attempts:[...e.attempts,{number:e.attempts.length+1,at:now,outcome:"prepared" as const,resolvedAt:null}]}:e);
 // The destination sees the same id and payload on every retry. No user/workspace,
 // title, raw summary, source URL, notes, prices, contact data or calendar fields.
 const manifest={schema:1,format:"TenderLoop-process-events",target:t,preparedAt:now,events:selected.map(e=>e.payload)};
 return {...success(book,next),manifest};
}
export function attestExport(book:ExportBook,id:string,attempt:number,outcome:"failed"|"delivered",now:string){
 if(!readExportBook(book,book.scope)||!iso(now)||!(outcome==="failed"||outcome==="delivered"))return fail("Nieprawidłowa aktualizacja próby.");
 const e=book.entries.find(x=>x.payload.id===id),last=e?.attempts.at(-1);
 if(!e||!last||last.number!==attempt||last.outcome!=="prepared"||last.at>now)return fail("Nie ma bieżącej oczekującej próby. Odśwież kolejkę.");
 return success(book,book.entries.map(x=>x===e?{...e,state:outcome,attempts:e.attempts.map(a=>a.number===attempt?{...a,outcome,resolvedAt:now}:a)}:x));
}
