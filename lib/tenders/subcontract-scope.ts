export const TRADES = {construction:"Budowlana",sanitary:"Sanitarna",electrical:"Elektryczna",hvac:"HVAC",telecom:"Teletechniczna",earthwork:"Ziemna / drogowa"} as const;
export type Trade=keyof typeof TRADES;
type Document={id:string;title:string;version?:number|string|null;source_url?:string|null;content_excerpt?:string|null};
type Row={id:string;label:string;reference?:string|null;source:string;quantity:number;unit:string;document_revision?:string|null};
export type TradeEvidence={trade:Trade;kind:"document"|"note"|"boq"|"design";origin:string;excerpt:string;sourceUrl?:string;reference?:string;quantity?:number;unit?:string};
const rules:Record<Trade,RegExp> = {
 construction:/\b(?:fundament|zbrojen|betonow|murow|tynk|strop|dach|okn[ao]|okien|drzwi|izolacj\w* termiczn|ocieplen|konstrukcj\w* stalow)\w*/u,
 sanitary:/\b(?:kanalizacj\w* (?:sanitarn\w*|deszczow\w*|ogolnosplawn\w*)|wodociag\w*|wodno.?kanalizac\w*|hydrant\w*|przylacz\w* wodn\w*|instalacj\w* sanitarn\w*|przepompown\w*|studni\w* kanalizac\w*|rurociag\w* wodn\w*)/u,
 electrical:/\b(?:rozdzielnic\w*|oswietlen\w*|instalacj\w* elektryczn\w*|uziemien\w*|k(?:ab[el]|abl)\w* energetyczn\w*|zasilan\w* elektryczn\w*|instalacj\w* odgromow\w*)/u,
 hvac:/\b(?:wentylacj\w*|klimatyzacj\w*|central\w* wentylac\w*|pomp\w* ciepl\w*|centraln\w* ogrzewan\w*|instalacj\w* grzewcz\w*|rekuper\w*|kotlown\w*)/u,
 telecom:/\b(?:swiatlowod\w*|teletechniczn\w*|okablowan\w* strukturaln\w*|kanalizacj\w* kablow\w*|sieci\w* telekomunikac\w*|system\w* cctv|system\w* ssp|instalacj\w* niskopradow\w*)/u,
 earthwork:/\b(?:wykop\w*|robot\w* ziemn\w*|korytow\w*|nawierzchni\w*|kostk\w* brukow\w*|podbudow\w* drogow\w*|urobk\w*)/u,
};
const normalize=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const action=/\b(?:budow|przebudow|rozbudow|modernizacj|wykon|montaz|demontaz|wymian|remont|ukladan|ulozen|uszczeln|instalowan|dostaw|zabezpieczen|robot)\w*/u;
const excluded=/\b(?:nie obejmuje|nie przewiduje|nie dotyczy|nie wykon\w*|bez|wylaczeni\w*|wykluczen\w*|zakaz|poza zakresem|odrebne postepowanie|wymagane doswiadczenie|warunek udzialu|referencj\w*|w okresie ostatnich|kryteri\w*|wadium)\b/u;
const ineligibleTitle=/\b(?:pytani\w*|odpowiedz\w*|formularz\w* ofertow\w*|referencj\w*|warunk\w* udzialu|oswiadczen\w* wykonawc\w*)\b/u;
const link=(v:unknown)=>{if(typeof v!=="string")return undefined;try{const u=new URL(v);return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?u.href:undefined;}catch{return undefined;}};
function matches(s:string,structured:boolean){const n=normalize(s);if(excluded.test(n)||s.length<5||(!structured&&!action.test(n)))return [];return (Object.keys(TRADES) as Trade[]).filter(t=>rules[t].test(n));}
export function reviewSubcontractScope(input:{documents?:readonly Document[];notes?:string|null;rows?:readonly Row[]}):{evidence:TradeEvidence[];documentCount:number;rowCount:number;truncated:boolean} {
 const result:TradeEvidence[]=[];const counts=new Map<Trade,number>();const seen=new Set<string>();let truncated=false;
 const push=(base:Omit<TradeEvidence,"trade">,part:string,structured:boolean)=>{for(const trade of matches(part,structured)){const k=trade+"|"+base.kind+"|"+base.origin+"|"+normalize(part);if(seen.has(k))continue;seen.add(k);if((counts.get(trade)??0)>=12){truncated=true;continue;}counts.set(trade,(counts.get(trade)??0)+1);result.push({...base,trade});}};
 const latest=new Map<string,Document>();const ambiguous=new Set<string>();
 for(const d of (input.documents??[]).slice(0,75)){const key=normalize(d.title.trim());const old=latest.get(key);const n=Number(d.version??1),o=Number(old?.version??1);if(!old||n>o){latest.set(key,d);ambiguous.delete(key);}else if(n===o&&old.content_excerpt!==d.content_excerpt)ambiguous.add(key);}
 const passages=(v:string)=>v.slice(0,18000).split(/\n+|(?<=[.!?;])\s+/u).map(s=>s.trim()).filter(Boolean).slice(0,160);
 for(const [key,d] of latest){if(ambiguous.has(key)||ineligibleTitle.test(key)||!d.content_excerpt)continue;for(const p of passages(d.content_excerpt)){if(p.length>600)continue;push({kind:"document",origin:d.title+" · wersja "+(d.version??1),excerpt:p,sourceUrl:link(d.source_url)},p,false);}}
 if(input.notes)for(const p of passages(input.notes)){if(p.length<=600)push({kind:"note",origin:"Zapisane notatki postępowania (nie dokument źródłowy)",excerpt:p},p,false);}
 const rows=(input.rows??[]).filter(r=>r.quantity>=0&&["boq","design"].includes(r.source));
 for(const r of rows.slice(0,500)){if(!r.label||r.label.length>600)continue;push({kind:r.source==="boq"?"boq":"design",origin:(r.source==="boq"?"Pozycja przedmiaru":"Pozycja projektu")+" · "+r.id,excerpt:r.label,reference:r.reference??undefined,quantity:Number.isFinite(r.quantity)&&r.quantity>0?r.quantity:undefined,unit:r.unit},r.label,true);}
 return {evidence:result,documentCount:latest.size,rowCount:rows.length,truncated:truncated||rows.length>500||(input.documents?.length??0)>75};
}
