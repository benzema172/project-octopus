/** Exact worksite statements, never buyer/contact/reference addresses. This
 * parser returns source spans, not coordinates or a guessed locality. */
import {amountContextLines} from "./amount-context";
export type WorksiteStatementKind="explicit"|"narrative"|"parcel"|"area";
export type WorksiteStatement={kind:WorksiteStatementKind;quote:string;value:string;offset:number};
const fold=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const bad=/\b(?:adres (?:zamawiajacego|siedziby|korespondencyjny|do korespondencji|do kontaktu)|siedziba zamawiajacego|dane teleadresowe|dla korespondencji|osoba do kontaktu|adres wykonawcy|adres podmiotu|adres urzedu do kontaktu|warun\w* udzialu|referencj\w*|wykaz\w* robot\w*|doswiadczen\w*|w ostatnich \d+ lat|nie jest miejscem|nie dotyczy miejsca|przykladow\w*)\b/u;
const label=/^(?:\s*\d+(?:\.\d+){0,4}[.)]?\s*)?(?:miejsce (?:realizacji|wykonania|prowadzenia) (?:zamówienia|robót|prac|inwestycji)|miejsce robót|adres (?:inwestycji|budowy|wykonywania robót|obiektu objętego zamówieniem)|lokalizacja (?:inwestycji|zamówienia|robót|obiektu)|teren inwestycji|miejsce świadczenia robót)\s*[:–-]\s*(.{2,250})?$/iu;
const narrative=/\b(?:roboty|prace|inwestycja|zadanie|obiekt)\s+(?:(?:budowlane|instalacyjne|sanitarne|elektryczne|ziemne|drogowe)\s+)?(?:(?:będą|będzie|zostaną|zostanie|jest|są)\s+)?(?:realizowan\p{L}*|wykonywan\p{L}*|prowad(zon|zić)\p{L}*|zlokalizowan\p{L}*)\s+(?:w|we|na terenie)\s+(.{2,230})/iu;
const parcel=/^(?:\s*\d+(?:\.\d+){0,4}[.)]?\s*)?(?:działk\p{L}*\s*(?:ewidencyjn\p{L}*\s*)?(?:nr\.?|numer)|obręb\s*(?:ewidencyjny|geodezyjny)?\s*[:–-])\s*.{2,230}$/iu;
const areaOnly=(s:string)=>/^(?:na terenie\s+|teren\s+|obszar\s+)?(?:gmin\p{L}*|powiat\p{L}*|wojewodztw\p{L}*)\b/u.test(fold(s))&&!/\b(?:miejscowosc\p{L}*|miasto|wies|ul\.|ulic\p{L}*|dzialk\p{L}*|obreb)\b/u.test(fold(s));
const headingContext=/\b(?:zamawiajacy|dane kontaktowe|dane teleadresowe|warunki udzialu|referencje|wykaz robot|doswiadczenie|dane wykonawcy)\b/u;
const referenceContext=/\b(?:warunki udzialu|referencje|wykaz robot|doswiadczenie)\b/u;
function contextBefore(raw:string,offset:number,explicit:boolean){
 const lines=raw.slice(Math.max(0,offset-800),offset).split(/\r?\n/u);lines.pop();
 for(let i=lines.length-1;i>=Math.max(0,lines.length-6);i--){
  const l=lines[i].trim();if(!l)break;
  if(/:\s*$/.test(l)||l.length<=65&&headingContext.test(fold(l)))return (explicit?referenceContext:headingContext).test(fold(l));
  if(!/^(?:\d+[.)]|[-–•])\s*/u.test(l))break;
 }return false;
}
export function parseWorksiteStatements(text:string,limit=24):{rows:WorksiteStatement[];limited:boolean}{
 const raw=text.slice(0,24000),rows:WorksiteStatement[]=[];let limited=text.length>raw.length;
 // Reuse the authority/historical gate also used by monetary evidence.
 const currentOffsets=new Set(amountContextLines(raw).filter(line=>line.amountEligible).map(line=>line.offset));
 const max=Math.min(60,Math.max(1,Number.isSafeInteger(limit)?limit:24));
 for(const line of raw.matchAll(/[^\r\n]+/gu)){
  const l=line[0];let quote=l.trim();const offset=(line.index??0)+l.indexOf(quote);
  if(!currentOffsets.has(offset)||quote.length<5||quote.length>360||bad.test(fold(quote)))continue;
  let kind:WorksiteStatementKind,value:string;
  const explicit=label.exec(quote),spoken=narrative.exec(quote);
  if(contextBefore(raw,offset,!!explicit))continue;
  if(explicit){
   kind="explicit";
   if(explicit[1])value=explicit[1].trim();
   else{
    // A native extraction can put the value on the very next physical
    // line. Do not bridge a blank line, heading, reference, or placeholder.
    // Keep the entire contiguous original span, including CRLF/whitespace.
    const next=/^[ \t]*\r?\n([^\r\n]*)/u.exec(raw.slice(offset+quote.length));
    if(!next)continue;
    value=next[1].trim();
    const valueOffset=offset+quote.length+next[0].length-next[1].length+next[1].indexOf(value);
    if(!currentOffsets.has(valueOffset)||value.length<2||value.length>250||/[:?]/u.test(value)||/^(?:\d+(?:\.\d+)*[.)]|[-–•])\s*/u.test(value)||
      /^(?:nie\b|brak\b|do uzgodnienia\b|nieustalon\p{L}*\b|pdf strona\b|strona \d+|https?:)/u.test(fold(value))||
      bad.test(fold(value))||label.test(value)||narrative.test(value)||parcel.test(value))continue;
    quote=raw.slice(offset,offset+quote.length+next[0].length).trimEnd();
    if(quote.length>360)continue;
   }
  }
  else if(spoken){kind="narrative";value=spoken[2].trim();}
  else if(parcel.test(quote)){kind="parcel";value=quote;}
  else continue;
  if(!value||bad.test(fold(value)))continue;
  if(areaOnly(value))kind="area";
  if(rows.length>=max){limited=true;break;}
  rows.push({kind,quote,value,offset});
 }
 return {rows,limited};
}
