/** Preserve exact lines and detect request/response context. A date printed
 * below a bidder's question is not an authoritative proposed answer. */
const question=/^(?:\d+[.)]\s*)?(?:pytanie(?:\s+wykonawcy)?(?:\s+(?:nr\.?\s*)?\d+)?|wniosek o wyjaśnienie|prośba wykonawcy|przykład|wzór)\s*[:–-](?:\s*.*)?$/iu;
const questionHeading=/^(?:\d+[.)]\s*)?(?:pytanie(?:\s+wykonawcy)?(?:\s+(?:nr\.?\s*)?\d+)?|pytania wykonawc(?:y|ów)|wniosek o wyjaśnienie|prośba wykonawcy|przykład|wzór)\s*[:–-]?\s*$/iu;
const answerHeading=/^(?:\d+[.)]\s*)?(?:odpowiedź(?:\s+zamawiającego)?(?:\s+na\s+pytanie)?(?:\s+(?:nr\.?\s*)?\d+)?|odpowiedzi zamawiającego|wyjaśnienie zamawiającego|stanowisko zamawiającego)\s*(?:[:–-]\s*(.*))?$/iu;
const answer=/^(?:\d+[.)]\s*)?(?:odpowiedź(?:\s+(?:nr\.?\s*)?\d+)?|wyjaśnienie zamawiającego|stanowisko zamawiającego)\s*[:–-]\s*(.*)$/iu;
export function dateContextLines(raw:string){
 let blocked=false,answerBlock=false;
 return [...raw.matchAll(/[^\r\n]+/gu)].map(m=>{
  const line=m[0],quote=line.trim(),offset=(m.index??0)+line.indexOf(quote);
  const a=answer.exec(quote)??answerHeading.exec(quote);if(a){blocked=false;answerBlock=true;return {quote,offset,eligible:true,answerBlock,text:(a[1]??"").trim()};}
  if(question.test(quote)||questionHeading.test(quote)){blocked=true;answerBlock=false;return {quote,offset,eligible:false,answerBlock,text:quote};}
  return {quote,offset,eligible:!blocked,answerBlock,text:quote};
 });
}
