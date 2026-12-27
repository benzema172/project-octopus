import {externalLink,tenderStatuses} from "./policy";
import {money} from "./market-comparison";

export const CHANGE_LIMIT=100;
export const CHANGE_KINDS=["source_change","clarification_logged","market_opening_logged","market_award_logged","document_added","case_changed","tender_value_changed","location_enriched","source_link_verified"] as const;
type Bag=Record<string,unknown>;
export type ChangeEvent={id:string;tender_id:string|null;kind:string;detail:unknown;created_at:string};
export type ChangeCase={id:string;title:string;status:string};
export type ChangeDoc={id:string;tender_id:string;title:string;version:number;source_url:string|null};
export type ChangeRow={id:string;caseId:string;title:string;status:string;category:"source"|"clarification"|"market"|"document"|"internal";label:string;summary:string;recordedAt:string;publishedAt:string|null;firstSeenAt:string|null;notificationAt:string|null;sourceUrl:string|null;before:string|null;after:string|null;action:"review"|"resolved"|"information";sourceType:"scanner"|"recorded"|"internal";repeatedRecords?:{id:string;recordedAt:string}[];sameRevisionDifferentEntries?:boolean};
export type ChangeFeed={rows:ChangeRow[];truncated:boolean;scan:null|{status:string;startedAt:string|null;finishedAt:string|null;sources:{source:string;status:string}[]}};
const obj=(x:unknown):Bag=>x&&typeof x==="object"&&!Array.isArray(x)?x as Bag:{};
const string=(x:unknown,max=300)=>typeof x==="string"?x.trim().slice(0,max):"";
const date=(x:unknown)=>typeof x==="string"&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const link=(x:unknown)=>typeof x==="string"?externalLink(x):null;
const amount=(x:unknown)=>{const n=money(x);return n===null?null:(n/100).toLocaleString("pl-PL",{style:"currency",currency:"PLN"});};
const labels:Record<string,string>={offer_deadline:"termin ofert",questions_deadline:"termin pytań",site_visit_at:"wizja lokalna",status:"etap",title:"nazwa",wadium:"wadium",work_location:"miejsce robót",formal_checklist:"checklista formalna",notes:"notatki",buyer:"zamawiający",source_url:"link źródłowy",procedure_url:"link postępowania",reference:"numer"};
// A rendered summary can omit fields. Only identical full bounded source details
// for the same case/kind/revision count as repeated records; differing evidence is retained.
function detailFingerprint(detail:Bag):string|null{
 try{const json=JSON.stringify(detail,(_key,value)=>value&&typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);return json.length<=24000?json:null;}catch{return null;}
}
export function buildChangeFeed(events:readonly ChangeEvent[],cases:readonly ChangeCase[],docs:readonly ChangeDoc[],resolutions:readonly {tender_id:string|null;detail:unknown}[],scan:unknown):ChangeFeed{
 const caseMap=new Map(cases.filter(c=>(tenderStatuses as readonly string[]).includes(c.status)).map(c=>[c.id,c]));
 const resolved=new Set(resolutions.map(r=>r.tender_id+":"+string(obj(r.detail).event_id)));
 const rows:ChangeRow[]=[];const seen=new Set<string>(),revisionGroups=new Map<string,Map<string,ChangeRow>>();
 for(const e of events.slice(0,CHANGE_LIMIT)){
  const c=e.tender_id?caseMap.get(e.tender_id):null,recordedAt=date(e.created_at),d=obj(e.detail);
  if(!c||!recordedAt||seen.has(e.id))continue;
  const revision=string(d.revision,200),sourceKey=["source_change","market_opening_logged","market_award_logged"].includes(e.kind)&&revision?JSON.stringify([c.id,e.kind,revision]):null;
  seen.add(e.id);const fingerprint=sourceKey?detailFingerprint(d):null;
  const previous=sourceKey&&fingerprint!==null?revisionGroups.get(sourceKey)?.get(fingerprint):null;
  if(previous){(previous.repeatedRecords??=[]).push({id:e.id,recordedAt});continue;}
  const add=(row:ChangeRow)=>{if(sourceKey&&fingerprint!==null){const group=revisionGroups.get(sourceKey)??new Map<string,ChangeRow>();if(group.size){row.sameRevisionDifferentEntries=true;for(const old of group.values())old.sameRevisionDifferentEntries=true;}group.set(fingerprint,row);revisionGroups.set(sourceKey,group);}rows.push(row);};
  const base={id:e.id,caseId:c.id,title:c.title,status:c.status,recordedAt,publishedAt:null,firstSeenAt:null,notificationAt:null,sourceUrl:null,before:null,after:null,action:"information",sourceType:"internal"} as const;
  if(e.kind==="source_change"){
   const old=date(d.old_deadline),next=date(d.new_deadline),changed=old!==next;
   add({...base,category:"source",label:"Zmiana ogłoszenia",summary:changed?"Termin ofert zmienił się. Zweryfikuj pełne dokumenty.":"Zarejestrowano nową wersję. Termin ofert bez odnotowanej zmiany; sprawdź zakres i dokumenty.",before:changed?old:null,after:changed?next:null,publishedAt:date(d.published_at),sourceUrl:link(d.source_url),action:"review",sourceType:"scanner"});continue;
  }
  if(e.kind==="clarification_logged"){const done=resolved.has(c.id+":"+e.id);add({...base,category:"clarification",label:"Odpowiedź zamawiającego",summary:[string(d.title),string(d.impact,500)].filter(Boolean).join(" · ")||"Zapisano odpowiedź.",sourceUrl:link(d.source_url),action:done?"resolved":"review",sourceType:"recorded"});continue;}
  if(e.kind==="market_opening_logged"){const a=amount(d.budgetGross);add({...base,category:"market",label:"Informacja z otwarcia",summary:(a?"Zapisany budżet brutto: "+a+". ":"Budżet nieodnotowany. ")+(Array.isArray(d.offers)?"Liczba zapisanych ofert: "+d.offers.length+".":"Brak listy cen."),sourceUrl:link(d.sourceUrl),publishedAt:date(d.publishedAt),firstSeenAt:date(d.firstSeenAt),notificationAt:date(d.notificationAt),sourceType:"recorded"});continue;}
  if(e.kind==="market_award_logged"){const a=amount(d.gross);add({...base,category:"market",label:"Rozstrzygnięcie",summary:d.outcome==="cancelled"?"Odnotowano unieważnienie.":d.outcome==="selected"&&string(d.bidder)&&a?"Odnotowano wybór: "+string(d.bidder)+" · "+a+" brutto.":"Niepełny zapis rezultatu.",sourceUrl:link(d.sourceUrl),publishedAt:date(d.publishedAt),firstSeenAt:date(d.firstSeenAt),notificationAt:date(d.notificationAt),sourceType:"recorded"});continue;}
  if(e.kind==="document_added"){const doc=docs.find(x=>x.id===d.document_id&&x.tender_id===c.id);add({...base,category:"document",label:"Zapisano dokument",summary:doc?doc.title+" · wersja "+doc.version:"Szczegóły dokumentu niedostępne.",sourceUrl:link(doc?.source_url),sourceType:"recorded",action:"review"});continue;}
  if(e.kind==="case_changed"){const fields=Array.isArray(d.fields)?d.fields.filter((k):k is string=>typeof k==="string").map(k=>labels[k]).filter(Boolean):[];const from=string(d.from),to=string(d.to);add({...base,category:"internal",label:"Edycja karty",summary:([from!==to&&from&&to?"Etap: "+from+" → "+to:"",fields.length?"Pola: "+fields.join(", "):"", "Wartości przed i po edycji pól nie były zapisane w tym zdarzeniu."]).filter(Boolean).join(" ")});continue;}
  if(e.kind==="tender_value_changed"){const prev=obj(d.previous),cur=obj(d.current);add({...base,category:"internal",label:"Zmieniono wartość w karcie",summary:"Wcześniej: "+(amount(prev.value_pln)??"nieustalona")+"; obecnie: "+(amount(cur.value_pln)??"nieustalona")+". Podstawa: "+(string(cur.value_basis)||"nieustalona")+".",sourceUrl:link(cur.value_source_url)});continue;}
  if(e.kind==="location_enriched"||e.kind==="source_link_verified"){add({...base,category:"source",label:e.kind==="location_enriched"?"Uzupełniono lokalizację":"Zweryfikowano link",summary:"Zapisana aktualizacja dowodów; nie oznacza nowego zakresu.",sourceUrl:link(d.source_url),sourceType:"scanner"});}
 }
 const s=obj(scan),summary=obj(s.summary),sources=Array.isArray(summary.sources)?summary.sources.slice(0,20).flatMap(x=>{const v=obj(x);const source=string(v.source),status=string(v.status);return source&&status?[{source,status}]:[];}):[];
 return {rows,truncated:events.length>CHANGE_LIMIT,scan:string(s.status)?{status:string(s.status),startedAt:date(s.created_at),finishedAt:date(s.finished_at),sources}:null};
}
