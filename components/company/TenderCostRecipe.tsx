"use client";
import {useState} from "react";
import {calculateCostRecipe,costRecipeMatches,MAX_RECIPE_MATERIALS,MAX_RECIPE_LABOR,type CostRecipe,type RecipeMaterial,type RecipeLabor} from "@/lib/tenders/cost-recipe";
import type {EstimateRow} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
type Material=Omit<RecipeMaterial,"consumption"|"waste"|"purchaseIncrement"|"price"|"delivery">&{consumption:number|null;waste:number|null;purchaseIncrement:number|null;price:number|null;delivery:RecipeMaterial["delivery"]|""};
type Labor=Omit<RecipeLabor,"hours">&{hours:number|null};
const emptyMaterial=():Material=>({name:"",unit:"",consumption:null,waste:null,purchaseIncrement:null,price:null,delivery:"",source:""});
const emptyLabor=():Labor=>({name:"",hours:null,source:""});
const val=(e:React.ChangeEvent<HTMLInputElement>)=>e.target.value===""?null:e.target.valueAsNumber;
const pln=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
const qty=(n:number)=>n.toLocaleString("pl-PL",{maximumFractionDigits:6});
type Props={row:EstimateRow;rows:readonly EstimateRow[];laborRate:number;onApply:(recipe:CostRecipe,material:number,hours:number)=>void;onRemove:()=>void};
export default function TenderCostRecipe({row,rows,laborRate,onApply,onRemove}:Props){
 const [materials,setMaterials]=useState<Material[]>(()=>row.cost_recipe?.materials??[emptyMaterial()]);
 const [labor,setLabor]=useState<Labor[]>(()=>row.cost_recipe?.labor??[emptyLabor()]);
 const [noMaterialReason,setNoMaterialReason]=useState(row.cost_recipe?.noMaterialReason??"");
 const [noLaborReason,setNoLaborReason]=useState(row.cost_recipe?.noLaborReason??"");
 const [deliveryNote,setDeliveryNote]=useState(row.cost_recipe?.deliveryNote??"");
 const [reviewed,setReviewed]=useState(false),[opened,setOpened]=useState(false),[selected,setSelected]=useState("");
 const candidate={version:1,label:row.label.trim(),unit:row.unit.trim(),quantity:row.quantity,materials,labor,noMaterialReason,noLaborReason,transport:row.transport,deliveryNote,reviewed:true};
 const calc=calculateCostRecipe(candidate),applied=row.cost_recipe,stale=!!applied&&!costRecipeMatches(applied,{...row,label:row.label.trim(),unit:row.unit.trim()});
 const alternatives=rows.filter(r=>r.id!==row.id&&r.label.trim()===row.label.trim()&&r.unit.trim()===row.unit.trim()&&r.cost_recipe&&costRecipeMatches(r.cost_recipe,r));
 const updateMaterial=(i:number,patch:Partial<Material>)=>{setMaterials(prev=>prev.map((m,n)=>n===i?{...m,...patch}:m));setReviewed(false);};
 const updateLabor=(i:number,patch:Partial<Labor>)=>{setLabor(prev=>prev.map((m,n)=>n===i?{...m,...patch}:m));setReviewed(false);};
 return <details className={s.editor} open={opened||stale} onToggle={e=>setOpened(e.currentTarget.open)}>
  <summary><strong>Receptura materiałów i robocizny</strong>{applied?stale?" · przelicz po zmianie ceny, obmiaru lub dostawy":" · zapisana w pozycji":""}</summary>
  <p className={base.muted}>Podaj zużycie materiałów i roboczogodziny na jednostkę robót. Przeliczymy ilości z odpadem oraz opcjonalnym zaokrągleniem do pełnych opakowań dla całej pozycji. Stawka robocizny z kosztorysu: {laborRate} zł/r-g. Nie dodajemy narzutu ani zysku.</p>
  {stale&&<p role="alert" className={s.pendingNotice}>Parametry pozycji zmieniły się. Przelicz recepturę lub odłącz i zweryfikuj koszty ręczne.</p>}
  {alternatives.length>0&&<div className={s.grid}><label className={base.field}>Wczytaj recepturę tej samej roboty<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Wybierz pozycję z tego kosztorysu</option>{alternatives.map(r=><option key={r.id} value={r.id}>{r.reference||r.label} · {r.quantity} {r.unit}</option>)}</select></label><button type="button" className={base.button} disabled={!selected} onClick={()=>{const p=alternatives.find(r=>r.id===selected)?.cost_recipe;if(p){setMaterials(p.materials);setLabor(p.labor);setNoMaterialReason(p.noMaterialReason);setNoLaborReason(p.noLaborReason);setDeliveryNote("");setReviewed(false);}}}>Wczytaj do podglądu</button></div>}
  {materials.map((m,i)=><fieldset key={i}><legend>Materiał {i+1}</legend><div className={s.grid}>
   <label className={base.field}>Nazwa materiału<input value={m.name} maxLength={150} onChange={e=>updateMaterial(i,{name:e.target.value})}/></label>
   <label className={base.field}>Jednostka zakupu<input value={m.unit} maxLength={30} onChange={e=>updateMaterial(i,{unit:e.target.value})}/></label>
   <label className={base.field}>Zużycie / j.m. robót<input type="number" min="0.000001" step="any" value={m.consumption??""} onChange={e=>updateMaterial(i,{consumption:val(e)})}/></label>
   <label className={base.field}>Odpad (%)<input type="number" min="0" max="100" step="any" value={m.waste??""} onChange={e=>updateMaterial(i,{waste:val(e)})}/></label>
   <label className={base.field}>Wielokrotność zakupu (0 = bez zaokrąglania)<input type="number" min="0" step="any" value={m.purchaseIncrement??""} onChange={e=>updateMaterial(i,{purchaseIncrement:val(e)})}/></label>
   <label className={base.field}>Cena netto / j.m. zakupu<input type="number" min="0.000001" step="any" value={m.price??""} onChange={e=>updateMaterial(i,{price:val(e)})}/></label>
   <label className={base.field}>Dostawa<select value={m.delivery} onChange={e=>updateMaterial(i,{delivery:e.target.value as Material["delivery"]})}><option value="">Wybierz</option><option value="included">W cenie materiału</option><option value="separate">Osobno w kosztorysie</option></select></label>
   <label className={base.field}>Źródło zużycia i ceny / data<input value={m.source} maxLength={300} onChange={e=>updateMaterial(i,{source:e.target.value})}/></label>
  </div>{calc&&<p>Zakup: {qty(calc.materials[i].purchased)} {m.unit} · odpad normatywny: {qty(calc.materials[i].loss)} {m.unit} · netto {pln(calc.materials[i].cost)}</p>}
  <button type="button" className={base.button} onClick={()=>{setMaterials(prev=>prev.filter((_,n)=>n!==i));setReviewed(false);}}>Usuń materiał {i+1}</button></fieldset>)}
  <button type="button" className={base.button} disabled={materials.length>=MAX_RECIPE_MATERIALS} onClick={()=>{setMaterials(prev=>[...prev,emptyMaterial()]);setReviewed(false);}}>Dodaj materiał</button>
  {!materials.length&&<label className={base.field}>Uzasadnienie braku materiałów<input value={noMaterialReason} maxLength={300} onChange={e=>{setNoMaterialReason(e.target.value);setReviewed(false);}}/></label>}
  {labor.map((l,i)=><fieldset key={i}><legend>Czynność robocza {i+1}</legend><div className={s.grid}>
   <label className={base.field}>Czynność<input value={l.name} maxLength={150} onChange={e=>updateLabor(i,{name:e.target.value})}/></label>
   <label className={base.field}>r-g / j.m. robót<input type="number" min="0.000001" step="any" value={l.hours??""} onChange={e=>updateLabor(i,{hours:val(e)})}/></label>
   <label className={base.field}>Źródło wydajności / założenie<input value={l.source} maxLength={300} onChange={e=>updateLabor(i,{source:e.target.value})}/></label>
  </div>{calc&&<p>Razem {qty(calc.labor[i].totalHours)} r-g</p>}<button type="button" className={base.button} onClick={()=>{setLabor(prev=>prev.filter((_,n)=>n!==i));setReviewed(false);}}>Usuń czynność {i+1}</button></fieldset>)}
  <button type="button" className={base.button} disabled={labor.length>=MAX_RECIPE_LABOR} onClick={()=>{setLabor(prev=>[...prev,emptyLabor()]);setReviewed(false);}}>Dodaj czynność</button>
  {!labor.length&&<label className={base.field}>Uzasadnienie braku robocizny<input value={noLaborReason} maxLength={300} onChange={e=>{setNoLaborReason(e.target.value);setReviewed(false);}}/></label>}
  <label className={base.field}>Kontrola dostawy: gdzie ujęto dowóz, czego nie dublować (transport pozycji: {qty(row.transport)} zł/j.m.)<textarea value={deliveryNote} maxLength={500} onChange={e=>{setDeliveryNote(e.target.value);setReviewed(false);}}/></label>
  <p className={base.notice}>Dostawę wliczoną w cenę materiału pomiń przy osobnym dowozie. Jeśli jest osobno, wskaż pozycję kosztorysu lub kalkulację transportu. Sprzęt, operatora, wywóz i utylizację rozlicz oddzielnie, nie powtarzając robocizny. Receptura nie zastępuje bilansu urobku ani kalkulatorów sprzętu i transportu.</p>
  {calc?<div className={s.grid} aria-label="Wynik receptury">{([["Materiał razem",pln(calc.materialTotal)],["Materiał / j.m.",qty(calc.materialUnit)+" zł"],["Robocizna razem",qty(calc.totalHours)+" r-g"],["Robocizna netto",pln(calc.totalHours*laborRate)],["Materiał + robocizna",pln(calc.materialTotal+calc.totalHours*laborRate)]]).map(([label,v])=><div className={s.costTile} key={label}><small>{label}</small><strong>{v}</strong></div>)}</div>:<p className={base.muted}>Uzupełnij wszystkie pola; jawne 0 oznacza brak odpadu lub zaokrąglenia. Powtórzone materiały i czynności wymagają rozdzielenia.</p>}
  <label className={s.confirmCosts}><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> Potwierdzam źródła, ilości i sposób rozliczenia dostaw oraz brak dublowania pracy.</label>
  <div className={base.actions}><button type="button" className={base.primary} disabled={!calc||!reviewed} onClick={()=>{if(calc&&reviewed){onApply(candidate as CostRecipe,calc.materialUnit,calc.unitHours);setReviewed(false);}}}>Zastosuj recepturę</button>{applied&&<button type="button" className={base.button} onClick={()=>{onRemove();setReviewed(false);}}>Odłącz recepturę (zweryfikuj ręcznie)</button>}</div>
  <p className={base.muted}>Zastosowanie zastępuje pola materiał i robocizna; nie zmienia wariantów kosztorysu ani nie zapisuje ich automatycznie.</p>
 </details>;
}
