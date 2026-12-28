import type { EstimateLine, EstimateRow } from "./estimates";

const norm=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const excav=/wykop|roboty ziemne|korytowan|odspajani|niwelacj|wybieran.{0,12}gruntu/u;
const water=/odwodni|iglofiltr|pompowan|wod[ay].{0,14}gruntow/u;
const defs=[
  {key:"haul",label:"Załadunek i wywóz gruntu",match:/wywoz|transport.{0,24}(grunt|urobk|ziem)|zalad.{0,24}(grunt|urobk|ziem)|przewoz.{0,24}(grunt|urobk|ziem)/u,component:"transport",guidance:"Sprawdź odległość, liczbę kursów i masę do wywozu; transport materiałów nie jest transportem urobku."},
  {key:"fees",label:"Opłaty za przyjęcie / zagospodarowanie",match:/utylizac|skladow|bramow|oplata.{0,20}(odbior|urobk)|odbior.{0,24}(urobk|gruntu|ziemi|gruzu|podbudow)|zagospodarowan.{0,20}urobk/u,component:"disposal",guidance:"Uzgodnij bilans mas, legalny odbiornik i opłatę. Nie licz opłaty za grunt wykorzystany ponownie."},
  {key:"assess_water",label:"Warunki wodne i odwodnienie",match:water,component:null,guidance:"Zweryfikuj projekt, poziom wód i konieczność pompowania; w razie braku odwodnienia zapisz uzasadnienie."},
  {key:"pump_hire",label:"Najem / praca pomp i osprzęt",match:/((najem|wynajem|koszt|praca|eksploatacj).{0,25}(pomp|iglofiltr)|(pomp|iglofiltr).{0,25}(najem|wynajem|koszt|praca|eksploatacj))/u,component:null,guidance:"Jeżeli potrzebne odwodnienie, rozpisz liczbę urządzeń, czas najmu, instalację i demontaż; nie wnioskuj z ogólnego kosztu sprzętu."},
  {key:"pump_power",label:"Zasilanie / paliwo pomp",match:/((energi|paliw|prad|zasilan|agregat).{0,35}(pomp|odwodni|iglofiltr)|(pomp|odwodni|iglofiltr).{0,35}(energi|paliw|prad|zasilan|agregat))/u,component:null,guidance:"Sprawdź zużycie energii/paliwa oraz czy są w cenie najmu lub odrębnej pozycji."},
  {key:"pump_discharge",label:"Odprowadzenie i odbiór wody",match:/zrzut.{0,15}wod|odprowadzen.{0,18}wod|odbiornik.{0,18}wod|oplata.{0,18}wod/u,component:null,guidance:"Ustal legalny odbiornik, instalację tymczasową i ewentualny koszt odbioru wody."},
  {key:"shoring",label:"Zabezpieczenie / szalunki wykopów",match:/szalun|umocnien.{0,18}wykop|zabezpieczen.{0,18}wykop|obudow.{0,18}wykop|systemow.{0,15}boks.{0,15}wykop|obudow.{0,18}systemow/u,component:null,guidance:"Sprawdź głębokość i warunki gruntowe; rozlicz montaż, najem i demontaż."},
  {key:"surface",label:"Odtworzenia nawierzchni / terenu",match:/odtworzen.{0,35}(nawierz|jezdn|chodnik|teren)|uporzadkowan.{0,18}terenu/u,component:null,guidance:"Porównaj granice odtworzeń i warstwy z projektem drogowym. Sprawdź wspólny obmiar."},
  {key:"soil",label:"Podsypka, zasypka i zagęszczenie",match:/podsypk|obsypk|zasypk|zageszcz/u,component:null,guidance:"Rozdziel grunt dowożony i z odzysku oraz badania zagęszczenia."},
  {key:"collision",label:"Kolizje i prace przy istniejących sieciach",match:/kolizj|istniejac.{0,18}(sieci|przewod|ruroc)|zabezpieczen.{0,18}(sieci|kabli)/u,component:null,guidance:"Zweryfikuj przebiegi sieci, uzgodnienia z gestorami i niekolidujące odcinki; nie doliczaj bez podstawy."},
] as const;
type Component="transport"|"disposal";
export type CostClueState="priced"|"zero"|"unpriced";
export type CostClue={row:EstimateRow;state:CostClueState;lineCost:number|null;component:Component|null};
export type MissingCheck={key:string;label:string;guidance:string;clues:CostClue[]};
export type OverlapClue={a:CostClue;b:CostClue;reason:string};
const rowText=(r:EstimateRow)=>norm([r.label,r.reference,r.note].filter(Boolean).join(" "));
const branch=(r:EstimateRow)=>{
  const t=norm([r.label,r.reference].filter(Boolean).join(" "));
  const tags=[/drogow|jezdni|chodnik|korytowan/u,/sanitarn|wodociag|kanalizac|rurociag/u,/elektrycz|kablow|oswietlen|kabel/u];
  const found=tags.map((x,i)=>x.test(t)?i:-1).filter(x=>x>=0);
  return found.length===1?found[0]:null;
};
const canonicalUnit=(u:string)=>norm(u).replace(/³/g,"3").replace(/²/g,"2").replace(/\s/g,"");

/** Read-only, conservative signals from actual FULL rows, not a document audit or price generator. */
export function reviewMissingCosts(rows:readonly EstimateRow[],priced:readonly EstimateLine[]){
  const full=rows.filter(r=>!r.historical_deduction&&r.applies_to.includes("full"));
  const keyed=full.map(row=>({row,text:rowText(row),label:norm(row.label)}));
  if(!keyed.some(x=>excav.test(x.text)))return {checks:[] as MissingCheck[],overlaps:[] as OverlapClue[],truncated:false};
  const pricedMap=new Map(priced.map(x=>[x.row.id,x]));
  function clue(row:EstimateRow,component:Component|null=null):CostClue{
    const line=pricedMap.get(row.id);
    const lineCost=line?.lineCost??null;
    const state:CostClueState=row.pricing_state==="pending"||lineCost===null?"unpriced":lineCost<=0||(component!==null&&row[component]<=0)?"zero":"priced";
    return {row,state,lineCost,component};
  }
  const hasWater=keyed.some(x=>water.test(x.text));
  const checks=defs.filter(d=>hasWater||!d.key.startsWith("pump_")).map(d=>{
    const clues=keyed.filter(({row,label})=>d.match.test(label)||(d.component!==null&&excav.test(label)&&row[d.component]>0)).map(({row,label})=>{
      // A paid excavation line mentioning haulage/landfill is not evidence that
      // its actual transport or disposal component has been priced.
      const bundled=d.component!==null&&excav.test(label);
      const component=d.component!==null&&(bundled||!d.match.test(label))?d.component:null;
      return clue(row,component);
    });
    return {key:d.key,label:d.label,guidance:d.guidance,clues};
  });
  const groups=new Map<string,EstimateRow[]>();
  for(const {row} of keyed){
    const unit=canonicalUnit(row.unit);
    if(!excav.test(norm(row.label))||!["m3","m2","m"].includes(unit)||!Number.isFinite(row.quantity)||row.quantity<=0||branch(row)===null)continue;
    const key=unit+":"+row.quantity;
    groups.set(key,[...(groups.get(key)??[]),row]);
  }
  const overlaps:OverlapClue[]=[];let truncated=false;
  outer:for(const group of groups.values())for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
    const a=group[i],b=group[j];if(a.id===b.id||branch(a)===branch(b))continue;
    // Exact quantity and unit across explicit different branches only. No finding for generic equal item count.
    if(overlaps.length>=40){truncated=true;break outer;}
    overlaps.push({a:clue(a),b:clue(b),reason:"Identyczny obmiar i jednostka, różne branże robót ziemnych. Mogą to być różne wykopy — porównaj lokalizację, przekrój, kilometraż i źródła."});
  }
  return {checks,overlaps,truncated};
}
