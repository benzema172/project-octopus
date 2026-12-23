import {officialPlanUrl} from "./planned-value";
export type PlanChange="added"|"changed"|"withdrawn"|"none"|"unknown";
export type PlanOpportunity={ref:string;family:string;version:number;position:string;planYear:number;publicationDate:string;title:string;amountNet:number|null;period:string;change:PlanChange;page:number;source:string};
export type PlanRadarResult={records:PlanOpportunity[];errors:string[]};
const refRegex=/^(\d{4})\/BZP (\d{8})\/(0[1-9]|[1-9]\d)\/P$/;
const posRegex=/^[12]\.[123]\.[1-9]\d{0,3}$/;
const dateValid=(x:string)=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function amountNet(v:string){if(v==="")return null;const normalized=v.replace(/[\u00a0\u202f ]/g,"").replace(/\s*PLN$/i,"");if(!/^\d{1,12}(?:,\d{2})?$/.test(normalized))throw Error("kwota: podaj PLN netto w zapisie polskim (np. 1 054 030,01), lub pozostaw puste");const n=Number(normalized.replace(",","."));if(n<=0||n>1e11)throw Error("kwota poza zakresem");return n;}
const periodOkay=(s:string)=>s===""||/^(?:I|II|III|IV) kwartał(?: \d{4}(?: r\.)?)?$/i.test(s)||/^(?:styczeń|luty|marzec|kwiecień|maj|czerwiec|lipiec|sierpień|wrzesień|październik|listopad|grudzień)(?: \d{4}(?: r\.)?)?$/i.test(s)||/^(?:0[1-9]|1[0-2])\/\d{4}$/.test(s);
const changeMap:Record<string,PlanChange>={"dodana pozycja":"added","zmiana pozycji":"changed","zmieniona pozycja":"changed","rezygnacja z pozycji":"withdrawn","usunięta pozycja":"withdrawn","bez zmian":"none","":"unknown"};
function clean(s:string){return s.trim().replace(/\s+/gu," ")}
// A deliberate human-verified structured transcription, not heuristic PDF/OCR.
// Each record cites the canonical exact plan version and PDF page; no fetches.
export function importPlanRadar(input:{ref:string;planYear:number;publicationDate:string;rows:string;verified:boolean}):PlanRadarResult{
 const ref=clean(input.ref),m=ref.match(refRegex);
 if(!input.verified||!m||!Number.isInteger(input.planYear)||input.planYear<2020||input.planYear>2100||!dateValid(input.publicationDate)||Number(input.publicationDate.slice(0,4))<Number(m[1]))return {records:[],errors:["Sprawdź dokładny numer wersji BZP, rok planu, datę publikacji i potwierdź zgodność z oficjalnym PDF."]};
 if(input.rows.length>60000)return {records:[],errors:["Limit tekstu: 60 000 znaków."]};
 const lines=input.rows.split(/\r?\n/).filter(x=>x.trim());
 if(lines.length>100)return {records:[],errors:["Limit: 100 pozycji w jednym imporcie."]};
 if(!lines.length)return {records:[],errors:["Wklej co najmniej jedną pozycję."]};
 const records:PlanOpportunity[]=[],errors:string[]=[],seen=new Set<string>();
 lines.forEach((line,i)=>{try{
  const columns=line.split("\t").map(clean);if(columns.length!==6)throw Error("wymagane 6 kolumn oddzielonych tabulatorem");
  const [position,title,amount,period,changeText,pageText]=columns;
  if(!posRegex.test(position)||seen.has(position))throw Error("nieprawidłowa lub powtórzona pozycja planu");
  if(!title||title.length>350)throw Error("tytuł wymagany (do 350 znaków)");
  if(!periodOkay(period)|| (period.match(/\b\d{4}\b/)?.[0]&&Number(period.match(/\b\d{4}\b/)![0])!==input.planYear))throw Error("nieustalony format okresu — wpisz dokładny kwartał/miesiąc roku planu albo puste");
  const changeKey=changeText.toLocaleLowerCase("pl-PL"),change=Object.hasOwn(changeMap,changeKey)?changeMap[changeKey]:null;if(!change)throw Error("nierozpoznany status aktualizacji — sprawdź źródło");
  if(!/^[1-9]\d{0,3}$/.test(pageText))throw Error("wymagana strona PDF");
  const source=officialPlanUrl("https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?"+new URLSearchParams({bzpNoticeNumber:ref})+"#page="+pageText,ref);
  if(!source)throw Error("nieprawidłowy odnośnik wersji planu");
  const net=amountNet(amount);
  seen.add(position);records.push({ref,family:m[1]+"/BZP "+m[2],version:Number(m[3]),position,planYear:input.planYear,publicationDate:input.publicationDate,title,amountNet:net,period,change,page:Number(pageText),source});
 }catch(e){errors.push("Wiersz "+(i+1)+": "+(e instanceof Error?e.message:"nieprawidłowe dane"));}});
 return errors.length?{records:[],errors}:{records,errors:[]};
}
// No silent deletion when a later import is partial. Keep latest observed item;
// records of older versions explicitly flagged by UI when newer version exists.
export function mergePlanRadar(previous:PlanOpportunity[],incoming:PlanOpportunity[]):PlanRadarResult{
 const map=new Map(previous.map(x=>[x.family+":"+x.position,x]));
 for(const r of incoming){const k=r.family+":"+r.position,old=map.get(k);
 if(old&&old.version===r.version&&JSON.stringify(old)!==JSON.stringify(r))return {records:previous,errors:["Sprzeczne dane dla tej samej wersji i pozycji "+r.ref+" "+r.position+". Zweryfikuj źródło."]};
 if(!old||old.version<r.version)map.set(k,r);
 }
 if(map.size>300)return {records:previous,errors:["Limit zapisanych pozycji podglądu: 300."]};
 return {records:[...map.values()],errors:[]};
}
export function latestPlanVersions(records:PlanOpportunity[]){const result:Record<string,number>={};for(const r of records)result[r.family]=Math.max(result[r.family]??0,r.version);return result;}

export function projectPlanWatch(history:PlanOpportunity[]){
 const rows=new Map<string,PlanOpportunity>();
 for(const r of history){const k=r.family+":"+r.position,old=rows.get(k);if(!old||old.version<r.version)rows.set(k,r);}
 return [...rows.values()];
}
