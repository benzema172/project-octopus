import type { EstimateLine, EstimateRow } from "./estimates";

export type ScopeDecision={state:"included"|"not_applicable";note:string;row_ids?:string[]};
export type ScopeDecisions=Record<string,ScopeDecision>;
export type ScopeCheck={
  key:string;label:string;guidance:string;candidateIds:string[];
  decision:ScopeDecision|null;valid:boolean;
};
const canonical=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const checkDefs=[
  {key:"haul",label:"Załadunek, transport i odległość wywozu",group:"earth",match:/wywoz|transport|zalad|przewoz/u,component:"transport",guidance:"Ustal ilości, odległość, liczbę kursów i możliwość ponownego użycia gruntu."},
  {key:"spoil",label:"Bilans mas i opłata za odbiór urobku",group:"earth",match:/urob|utylizac|skladow|zagospodarowan|bilans.{0,12}mas/u,component:"disposal",guidance:"Nie zakładaj opłaty dla całej objętości wykopu, jeśli można grunt wykorzystać na budowie."},
  {key:"dewatering",label:"Odwodnienie, pompy i energia",group:"earth",match:/odwodni|iglofiltr|pompowan|pomp[ay]|odprowadzen.{0,12}wod/u,component:null,guidance:"Sprawdź poziom wód, czas najmu, obsługę i zrzut wody; jeśli niewymagane wyjaśnij dlaczego."},
  {key:"shoring",label:"Szalunki i zabezpieczenie wykopu",group:"earth",match:/szalun|umocnien.{0,12}wykop|zabezpieczen.{0,12}wykop|obudow.{0,12}wykop/u,component:null,guidance:"Sprawdź przekroje, warunki gruntowe i koszty montażu, najmu oraz demontażu."},
  {key:"backfill",label:"Podsypka, obsypka, zasypka i zagęszczenie",group:"earth",match:/podsypk|obsypk|zasypk|zageszcz/u,component:null,guidance:"Rozdziel grunt z odzysku i dowożony; sprawdź warstwy oraz badania zagęszczenia."},
  {key:"restoration",label:"Odtworzenia nawierzchni i terenu",group:"earth",match:/odtworzen|nawierzchni|chodnik|uporzadkowan.{0,12}terenu/u,component:null,guidance:"Ustal granicę robót w projekcie. Nie powtarzaj pozycji drogowej w sanitarnej."},
  {key:"survey",label:"Geodezja i pomiary powykonawcze",group:"earth",match:/geodez|tyczen|inwentaryzac.{0,15}powykonawcz/u,component:null,guidance:"Zweryfikuj koszt wytyczenia, pomiarów i dokumentów odbiorowych."},
  {key:"sanitary_test",label:"Próby, płukanie, dezynfekcja i odbiór instalacji",group:"sanitary",match:/proba|proby|szczelnosc|plukan|dezynfekc|cctv|inspekcj|rozruch/u,component:null,guidance:"Zweryfikuj wymagania projektu i STWiORB, także podwykonawcę, protokoły i uruchomienie."},
  {key:"electric_test",label:"Pomiary elektryczne, rozruch i protokoły",group:"electric",match:/pomiar|proba|proby|rezystanc|rozruch|protokol/u,component:null,guidance:"Sprawdź wymagane pomiary, sprzęt, uprawnienia, uruchomienie i dokumentację."},
  {key:"site_cost",label:"Koszty organizacji budowy i zabezpieczeń",group:"earth",match:/organizac.{0,12}budow|zaplecz|ogrodzen|oznakowan|organizac.{0,18}ruch/u,component:null,guidance:"Sprawdź zaplecze, wygrodzenia, czasową organizację ruchu i niezbędne koszty bezpośrednie; nie doliczaj własnego narzutu."},
] as const;
const groups={
  earth:/wykop|roboty ziemne|korytowan|odspajani|niwelacj|wybieran.{0,12}gruntu/u,
  sanitary:/rurociag|wodociag|kanalizac|instalac.{0,12}sanitar|przepompown/u,
  electric:/instalac.{0,15}elektry|rozdzielni|kabel|kablow|oswietlen/u
};
export const scopeCheckKeys=checkDefs.map(x=>x.key);
export function validScopeDecisions(value:unknown):value is ScopeDecisions{
  return Boolean(value&&typeof value==="object"&&!Array.isArray(value)&&Object.entries(value).every(([key,v])=>
    (scopeCheckKeys as readonly string[]).includes(key)&&v&&typeof v==="object"&&
    ["included","not_applicable"].includes(v.state)&&typeof v.note==="string"&&v.note.trim().length>0&&v.note.length<=1200&&
    (v.row_ids===undefined||(Array.isArray(v.row_ids)&&v.row_ids.length<=100&&v.row_ids.every((id:unknown)=>typeof id==="string"&&id.length>0&&id.length<=200)))
  ));
}
/** Keyword signals only suggest candidates. A reviewer must link a confirmed, nonzero line
 * or explain why this cost is not applicable / already covered by an explicitly linked bundle. */
export function reviewScope(rows:readonly EstimateRow[],priced:readonly EstimateLine[],decisions?:ScopeDecisions):ScopeCheck[]{
  const full=rows.filter(r=>!r.historical_deduction&&r.applies_to.includes("full"));
  const text=full.map(r=>canonical([r.label,r.reference,r.note].filter(Boolean).join(" "))).join(" ");
  const pricedMap=new Map(priced.filter(r=>r.lineCost>0).map(r=>[r.row.id,r]));
  return checkDefs.filter(def=>groups[def.group].test(text)).map(def=>{
    const candidates=full.filter(r=>pricedMap.has(r.id)&&(def.match.test(canonical([r.label,r.note].filter(Boolean).join(" ")))||
      (def.component&&groups.earth.test(canonical(r.label))&&r[def.component]>0))).map(r=>r.id);
    const decision=decisions?.[def.key]??null;
    const valid=!!decision&&!!decision.note.trim()&&(decision.state==="not_applicable"||
      (decision.state==="included"&&!!decision.row_ids?.length&&decision.row_ids.every(id=>pricedMap.has(id))));
    return {key:def.key,label:def.label,guidance:def.guidance,candidateIds:candidates,decision,valid};
  });
}
