/** Preserve exact lines and detect request/response context. A date printed
 * below a bidder's question is not an authoritative proposed answer. */
const question=/^(?:\d+[.)]\s*)?(?:pytanie(?:\s+(?:nr\.?\s*)?\d+)?|wniosek o wyjaśnienie|prośba wykonawcy|przykład|wzór)\s*[:–-](?:\s*.*)?$/iu;
const answer=/^(?:\d+[.)]\s*)?(?:odpowiedź(?:\s+(?:nr\.?\s*)?\d+)?|wyjaśnienie zamawiającego|stanowisko zamawiającego)\s*[:–-]\s*(.*)$/iu;
export function dateContextLines(raw:string){
 let blocked=false;
 return [...raw.matchAll(/[^\r\n]+/gu)].map(m=>{
  const line=m[0],quote=line.trim(),offset=(m.index??0)+line.indexOf(quote);
  const a=answer.exec(quote);if(a){blocked=false;return {quote,offset,eligible:true,text:a[1].trim()};}
  if(question.test(quote)){blocked=true;return {quote,offset,eligible:false,text:quote};}
  return {quote,offset,eligible:!blocked,text:quote};
 });
}
