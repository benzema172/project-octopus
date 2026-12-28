/** Evidence-only contract agent. Never a legal judgment, never an automatic
 * bid decision or estimate mutation. Exact source clauses, bounded local work. */
import {amountContextLines} from "./amount-context";
import {collectLocalDocumentPassages} from "./local-document-semantic";
import {currentFactSeries,type FactDocument} from "./document-series";
import {chatDocumentLink} from "./document-chat";
import {scopeDocumentRole} from "./scope-agent";
export type ContractRevision={id:string;title:string;version?:number|string|null;content_excerpt?:string|null;source_url?:string|null;created_at?:string|null};
export const CONTRACT_CATEGORIES=[
 ["penalties","Kary umowne i ograniczenia"],
 ["payment","Płatności i rozliczenia"],
 ["warranty","Gwarancja i rękojmia"],
 ["extra","Roboty dodatkowe i zmiany"],
 ["acceptance","Odbiory"],
 ["deadlines","Terminy realizacji"],
 ["indexation","Waloryzacja ceny"],
 ["termination","Odstąpienie i rozwiązanie"],
 ["security","Zabezpieczenie / potrącenia"],
] as const;
export type ContractCategory=typeof CONTRACT_CATEGORIES[number][0];
export type ContractEvidence={category:ContractCategory;documentId:string;title:string;version:number;page:number|null;sourceUrl:string|null;excerpt:string;start:number;end:number;indicators:string[];signals:string[];role:"contract"|"swz"|"clarification"};
const cues:Record<ContractCategory,RegExp>={
 penalties:/kar(?:a|y|ę|ach|ami|om)\s+umown|kar(?:a|y|ę)\s+za\b|odszkodowani|limit\s+kar|łączn[aąe]\s+(?:wysokoś|wartoś)\p{L}*\s+kar/iu,
 payment:/płatnoś|zapłat[ayę]|termin\w*\s+(?:płatnoś|zapłat)|faktur|rozliczeni|wynagrodzeni[aeo]\s+(?:ryczałtow|kosztorysow|częściow)|zaliczk/iu,
 warranty:/gwarancj|rękojmi|usuwani[ea]\s+wad|usuni[eę]ci[ea]\s+wad/iu,
 extra:/robot[ay]\s+dodatkow|robot[ay]\s+zamienn|zmian[ayę]\s+(?:umow|zakres)|aneks|zamówieni[a-ząęłóśżź]+\s+dodatkow/iu,
 acceptance:/odbior(?:u|y|em|ów)|odbiór|protok[oó]ł\s+(?:odbior|końcow)|odmow[aę]\s+odbior/iu,
 deadlines:/termin\w*\s+(?:realizacj|wykonani|zakończeni|rozpoczęci|przekazani|ukończeni)|czas\s+realizacj|harmonogram\w*|opóźnieni[aeu]\s+w\s+wykonani/iu,
 indexation:/waloryzacj|zmian[ayę]\s+(?:wysokości\s+)?wynagrodzenia\s+(?:z powodu|w związku|w przypadku zmiany cen)/iu,
 termination:/odstąpieni[ea]\s+od\s+umowy|odstąpić\s+od\s+umowy|rozwiązani[ea]\s+umowy|wypowiedzeni[ea]\s+umowy/iu,
 security:/zabezpieczeni\p{L}*\s+należytego\s+wykonania|potrąceni\p{L}*\s+z\s+wynagrodzenia|zatrzyman\p{L}*\s+(?:części\s+)?wynagrodzenia|kaucj\p{L}*/iu,
};
const rawPatterns:Record<ContractCategory,readonly [string,RegExp][]>={
 penalties:[["Naliczanie dzienne",/za\s+każd\p{L}*\s+(?:dzień|dobę)\b/iu],["Limit łączny wskazany",/\b(?:łączn\p{L}*\s+(?:wysokość|wartość|kwota)\s+kar|maksymaln\p{L}*\s+(?:wysokość|kwota)\s+kar|limit\s+kar)\b/iu],["Odszkodowanie ponad kary",/odszkodowani\p{L}*\s+(?:uzupełniając\p{L}*|przewyższając\p{L}*|ponad|na zasadach ogólnych)/iu]],
 payment:[["Ryczałt",/wynagrodzeni\p{L}*\s+ryczałtow\p{L}*/iu],["Rozliczenia etapowe",/\b(?:faktur\p{L}* częściow\p{L}*|płatnoś\p{L}* częściow\p{L}*|rozliczeni\p{L}* etapow\p{L}*|zaliczk\p{L}*)\b/iu],["Zależność zapłaty od odbioru",/\b(?:po|od|warunk\p{L}*|pod\s+warunkiem)\s+(?:podpisani\p{L}*\s+)?(?:bezusterkow\p{L}*\s+)?(?:protokoł\p{L}*\s+)?odbior\p{L}*/iu]],
 warranty:[["Termin usunięcia wad",/\b(?:usunięci\p{L}*|usuwani\p{L}*)\s+wad\b/iu],["Wydłużenie gwarancji po naprawie",/gwarancj\p{L}*\s+(?:biegnie na nowo|ulega przedłużeniu)/iu]],
 extra:[["Pisemna zgoda / aneks",/\b(?:aneks\p{L}*|pisemn\p{L}*\s+zgod\p{L}*)\b/iu],["Ograniczenie dodatkowej zapłaty",/\b(?:bez dodatkowego wynagrodzenia|nie przysługuje dodatkowe wynagrodzenie|na własny koszt)\b/iu]],
 acceptance:[["Odbiór bezusterkowy",/\bbezusterkow\p{L}*\b/iu],["Uprawnienie odmowy",/\b(?:odmow\p{L}*\s+odbior\p{L}*|odmówić odbioru)\b/iu]],
 deadlines:[["Harmonogram",/harmonogram\p{L}*/iu],["Termin od zdarzenia",/\b(?:od dnia|od daty)\s+(?:zawarci\p{L}*|podpisani\p{L}*|przekazani\p{L}*)/iu]],
 indexation:[["Wyłączenie waloryzacji",/\b(?:nie przewiduje\s+waloryzacji|waloryzacja\s+(?:nie przysługuje|nie jest przewidziana)|bez waloryzacji)\b/iu],["Próg / ograniczenie waloryzacji",/\b(?:próg|limit|maksymaln\p{L}*|nie częściej|nie wcześniej|wskaźnik)\b/iu]],
 termination:[["Odstąpienie jednostronne",/\b(?:zamawiający\s+(?:może|ma prawo)\s+odstąpić|jednostronn\p{L}*)\b/iu],["Odstąpienie za zwłokę / opóźnienie",/\b(?:zwłok\p{L}*|opóźnieni\p{L}*)\b/iu]],
 security:[["Zwrot / zatrzymanie zabezpieczenia",/\b(?:zwrot\p{L}*|zatrzyman\p{L}*|potrąceni\p{L}*)\b/iu],["Podstawa potrącenia",/\b(?:z|od)\s+wynagrodzenia\b/iu]],
};
// JavaScript's ASCII word boundary would miss Polish “dzień” or “Łączna”.
const polishWordBoundary=String.raw`(?:(?<![\p{L}\p{N}])(?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])(?![\p{L}\p{N}]))`;
const patterns=Object.fromEntries(CONTRACT_CATEGORIES.map(([k])=>[k,rawPatterns[k].map(([label,p])=>[label,new RegExp(p.source.replace(/\\b/gu,polishWordBoundary),p.flags)] as const)])) as unknown as Record<ContractCategory,readonly (readonly [string,RegExp])[]>;
const valueCues=[/\d+(?:[,.]\d+)?\s*%/gu,/(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d+)?\s*(?:zł(?:ote|otych)?|PLN)\b/giu,/\d+\s*(?:dni|dniach|dzień|doby|dobę|tygodni(?:e|a)?|miesięcy|miesiąc(?:e|a)?|lat|rok(?:u)?|godzin(?:y|ę)?)\b/giu,/\b\d{1,2}[.\-/]\d{1,2}[.\-/]\d{4}\b/gu,/(?:łączn[aąe]\s+(?:wysokość|wartość)|maksymaln\w+\s+(?:wysokość|kwot\w+)|(?:brutto|netto)|za\s+każd\w+\s+(?:dzień|dobę))/giu];
const MAX_DOCUMENTS=75,MAX_TEXT=20000,MAX_PER_CATEGORY=12,MAX_QUOTE=600;
const privateCoordinates=/(?:@|\b(?:PESEL|telefon|tel\.|e-mail|email|rachun(?:ek|ku|kiem) bankow|numer rachunku|nr rachunku)\b|\b\d{2}(?:\s?\d{4}){6}\b)/iu;
const exclude=/[?]|\b(?:prosimy|wnosimy|przykład|przykładow|dotychczas|historyczn|poprzedni|nieaktualn|przed zmianą)\p{L}*\b/iu;
const foldTitle=(s:string)=>s.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
function validVersion(value:ContractRevision["version"]){return value!=null&&Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null;}
function role(d:ContractRevision):ContractEvidence["role"]|null{const r=scopeDocumentRole(d.title);if(r==="contract"||r==="swz"||r==="clarification")return r;return /\bsiwz\b/iu.test(d.title)?"swz":null;}
function clauses(raw:string){
 const rows:{start:number;end:number;text:string}[]=[];
 for(const l of amountContextLines(raw)){if(!l.amountEligible||exclude.test(l.text))continue;
  const textStart=l.quote.indexOf(l.text);if(textStart<0)continue;
  const re=/[^]+?(?:[.!;](?=\s+\p{Lu}|\s*$)|$)/gu;
  for(const p of l.text.matchAll(re)){const text=p[0].trim();if(!text)continue;const start=l.offset+textStart+(p.index??0)+p[0].indexOf(text);rows.push({start,end:start+text.length,text});}
 }
 return rows;
}
export function reviewContract(documents:readonly ContractRevision[],history?:{total:number|null;partial:boolean}){
 const scoped=documents.filter(d=>role(d)!==null),ambiguousTitles:string[]=[],bad=new Set<string>(),groups=new Map<string,ContractRevision[]>();
 for(const d of scoped){const key=foldTitle(d.title);const a=groups.get(key)??[];a.push(d);groups.set(key,a);}
 for(const [key,group] of groups){const versions=group.map(d=>validVersion(d.version));const latest=Math.max(...versions.map(v=>v??-1));if(versions.some(v=>v===null)||group.filter(d=>validVersion(d.version)===latest).length>1){bad.add(key);ambiguousTitles.push(group[0].title);}}
 const clean:FactDocument[]=scoped.filter(d=>!bad.has(foldTitle(d.title))).map(d=>({...d,version:validVersion(d.version)!}));
 const selected=currentFactSeries(clean).latest;const result=Object.fromEntries(CONTRACT_CATEGORIES.map(([key])=>[key,[]])) as unknown as Record<ContractCategory,ContractEvidence[]>;
 const skipped=selected.filter(d=>!d.content_excerpt?.trim()||d.content_excerpt.length>MAX_TEXT).length;
 const readable=selected.filter(d=>!!d.content_excerpt?.trim()&&d.content_excerpt!.length<=MAX_TEXT).slice(0,MAX_DOCUMENTS);
 const pass=collectLocalDocumentPassages(readable),map=new Map<string,typeof pass.passages>();for(const p of pass.passages){const a=map.get(p.documentId)??[];a.push(p);map.set(p.documentId,a);}
 const limited:ContractCategory[]=[],seen=new Set<string>();let overlong=0;const batches=new Map<ContractCategory,ContractEvidence[][]>(CONTRACT_CATEGORIES.map(([key])=>[key,[]]));
 for(const d of readable){const value=d.content_excerpt!,kind=role(d)!;const batch=new Map<ContractCategory,ContractEvidence[]>(CONTRACT_CATEGORIES.map(([key])=>[key,[]]));
  for(const seg of clauses(value)){
   if(privateCoordinates.test(seg.text))continue;
   for(const [category] of CONTRACT_CATEGORIES){if(!cues[category].test(seg.text))continue;if(seg.text.length>MAX_QUOTE){overlong++;continue;}
    const dedupe=d.id+"\0"+category+"\0"+seg.text;if(seen.has(dedupe))continue;seen.add(dedupe);
    const items=batch.get(category)!;if(items.length>=MAX_PER_CATEGORY){if(!limited.includes(category))limited.push(category);continue;}
    const indicators=[...new Set(valueCues.flatMap(r=>[...seg.text.matchAll(r)].map(m=>m[0])))].slice(0,16);
    const p=map.get(d.id)?.find(p=>p.offset<=seg.start&&p.offset+p.quote.length>=seg.end);
    items.push({category,documentId:d.id,title:d.title,version:d.version,sourceUrl:p?.sourceUrl??chatDocumentLink(d.source_url),page:p?.pageLabel??null,excerpt:seg.text,start:seg.start,end:seg.end,indicators,signals:patterns[category].filter(([,p])=>p.test(seg.text)).map(([label])=>label),role:kind});
   }
  }
  for(const [category] of CONTRACT_CATEGORIES)batches.get(category)!.push(batch.get(category)!);
 }
 for(const [category] of CONTRACT_CATEGORIES){const groups=batches.get(category)!;for(let i=0;i<MAX_PER_CATEGORY;i++)for(const g of groups){if(!g[i])continue;if(result[category].length===MAX_PER_CATEGORY){if(!limited.includes(category))limited.push(category);continue;}result[category].push(g[i]);}}
 const historyPartial=history?history.partial||history.total===null||history.total!==documents.length:false;
 const documentLimit=readable.length<selected.length-skipped;
 const missingLinks=Object.values(result).flat().filter(e=>!e.sourceUrl).length;
 const partial=historyPartial||skipped>0||ambiguousTitles.length>0||documentLimit||limited.length>0||overlong>0||missingLinks>0||!readable.length||pass.coverage.truncated>0||pass.coverage.passageLimitReached;
 return {categories:result,selectedCount:selected.length,readableCount:readable.length,skippedCount:skipped,excludedCount:documents.length-scoped.length,olderCount:clean.length-selected.length,ambiguousTitles,limited,documentLimit,historyPartial,overlong,missingLinks,partial};
}
