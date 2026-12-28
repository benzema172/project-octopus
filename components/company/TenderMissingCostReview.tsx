import type {ReactNode} from "react";
import type {CostClue,MissingCheck,OverlapClue} from "@/lib/tenders/missing-cost-review";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
const labels={priced:"Pozycja ma cenę > 0",zero:"Zero w pozycji / składniku",unpriced:"Nie ma wyceny"};
const sources={boq:"Przedmiar",design:"Projekt",added:"Uzupełnienie"};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
export const estimateRowAnchor=(id:string)=>"tender-estimate-row-"+encodeURIComponent(id);
function RowClue({clue}:{clue:CostClue}){
  const r=clue.row;
  return <li><a href={"#"+estimateRowAnchor(r.id)}>{r.label}</a> · {sources[r.source]} · {r.quantity.toLocaleString("pl-PL")} {r.unit} · <strong>{labels[clue.state]}</strong>{clue.lineCost!==null&&<> ({money.format(clue.lineCost)} za całą pozycję)</>}{clue.component&&<> · {clue.component==="transport"?"transport":"odbiór/utylizacja"}: {money.format(r[clue.component])}/j.m.</>}{r.reference&&<small style={{display:"block",overflowWrap:"anywhere"}}>Odwołanie: {r.reference}{r.document_revision?" · "+r.document_revision:""}</small>}</li>;
}
export default function TenderMissingCostReview({checks,overlaps,truncated,children}:{checks:MissingCheck[];overlaps:OverlapClue[];truncated:boolean;children?:ReactNode}){
  if(!checks.length&&!children)return null;
  return <details className={s.editor}><summary><strong>{checks.length?<>Audyt szczegółowy robót ziemnych · {checks.filter(c=>!c.clues.some(x=>x.state==="priced")).length} bez dodatniej pozycji kosztowej · {overlaps.length}{truncated?"+":""} możliwych nakładek</>:"Audyt technologii i kosztów"}</strong></summary>
    {checks.length>0&&<p className={base.muted}>Podpowiedzi tylko z obecnych wierszy FULL, nie z projektu jako całości. Dodatnia cena pasującej pozycji nie dowodzi ujęcia konkretnego kosztu. Uzasadnij w kontroli kompletności, czy robota jest wymagana i gdzie została wyceniona. Nie zmieniamy obmiaru ani cen.</p>}
    {checks.map(c=><details key={c.key} className={s.scopeCheck}><summary><strong>{c.label}</strong> · {c.clues.length?c.clues.some(x=>x.state==="priced")?"Kandydat do weryfikacji":"Brak dodatniego dopasowania kosztowego":"Brak wskazanej pozycji"}</summary><p>{c.guidance}</p>{c.clues.length?<ul>{c.clues.slice(0,20).map(clue=><RowClue key={clue.row.id} clue={clue}/>)}{c.clues.length>20&&<li>I jeszcze {c.clues.length-20} pasujących pozycji — sprawdź tabelę FULL.</li>}</ul>:<p>Brak wskazówki nie oznacza, że praca jest wymagana lub pominięta.</p>}</details>)}
    {overlaps.length>0&&<details className={s.scopeCheck}><summary><strong>Możliwy wspólny obmiar — {overlaps.length}{truncated?"+":""} par</strong></summary><p>Nie odejmuj tych robót bez sprawdzenia projektu; sama równość ilości nie jest dowodem podwójnego kosztu.</p>{overlaps.map(o=><div key={o.a.row.id+"|"+o.b.row.id}><p>{o.reason}</p><ul><RowClue clue={o.a}/><RowClue clue={o.b}/></ul></div>)}{truncated&&<p>Pokazano maksymalnie 40 par.</p>}</details>}
    {children}
  </details>;
}
