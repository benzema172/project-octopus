import {signedGrosz} from "./historical-deduction";
import {calculateEstimates,ESTIMATE_VARIANTS,type EstimateInput,type EstimateRow,type EstimateVariant,type EstimateResult} from "./estimates";

export const variantNames={boq:"Przedmiar",design:"Projekt",full:"Pełny zakres"} as const;
export const costLabels={material:"Materiały",labor:"Robocizna",equipment:"Sprzęt i najem",transport:"Transport",disposal:"Odbiór i utylizacja",other:"Pozostałe koszty",rounding:"Różnica zaokrągleń"} as const;
export type CostBreakdown=Record<keyof typeof costLabels,number>;
const cents=(n:number)=>signedGrosz(n)??Math.round(n*100);
const difference=(a:number|null,b:number|null)=>a===null||b===null?null:(cents(b)-cents(a))/100;

/** Breakdown of the confirmed subtotal only; separately reconcile rounding of extended lines. */
export function estimateBreakdown(result:EstimateResult,variant:EstimateVariant,laborRate:number):CostBreakdown{
  const sum={material:0,labor:0,equipment:0,transport:0,disposal:0,other:0,rounding:0};
  for(const {row} of result.variants[variant].rows){
    sum.material+=cents(row.material*row.quantity);
    sum.labor+=cents(row.labor_hours*laborRate*row.quantity);
    sum.equipment+=cents(row.equipment*row.quantity);
    sum.transport+=cents(row.transport*row.quantity);
    sum.disposal+=cents(row.disposal*row.quantity);
    sum.other+=cents(row.other*row.quantity);
  }
  sum.rounding=cents(result.variants[variant].pricedSubtotal)-Object.values(sum).reduce((a,b)=>a+b,0);
  return Object.fromEntries(Object.entries(sum).map(([k,v])=>[k,v/100])) as CostBreakdown;
}

export type RevisionLine={
  id:string;label:string;kind:"Dodano"|"Usunięto"|"Zmieniono";
  changes:string[];beforeQuantity:number|null;afterQuantity:number|null;
  beforeUnit:string|null;afterUnit:string|null;beforeUnitCost:number|null;afterUnitCost:number|null;
  beforeCost:number|null;afterCost:number|null;delta:number|null;
};
export type VariantComparison={
  variant:EstimateVariant;rows:RevisionLine[];
  beforeDirect:number|null;afterDirect:number|null;directDelta:number|null;
  beforeOffer:number|null;afterOffer:number|null;offerDelta:number|null;
};
const fieldLabels={
  label:"Opis",unit:"Jednostka",quantity:"Ilość",source:"Źródło",reference:"Odwołanie",
  document_revision:"Wersja dokumentu",price_reference:"Źródło ceny",note:"Uwagi",
  full_scope_note:"Rozstrzygnięcie zakresu",pricing_state:"Potwierdzenie ceny",
  material:"Materiał",labor_hours:"r-g/j.m.",equipment:"Sprzęt",transport:"Transport",disposal:"Utylizacja",other:"Pozostałe"
} as const;
const scalar=(value:unknown)=>value==null||value===""?null:value;

/** Compare stable row IDs and explicit membership only. Never infer identity from labels or treat unknown prices as zero. */
export function compareEstimateRevisions(previous:EstimateInput,current:EstimateInput):Record<EstimateVariant,VariantComparison>{
  const a=calculateEstimates(previous),b=calculateEstimates(current);
  const scope=(input:EstimateInput,variant:EstimateVariant)=>{
    const rows=new Map<string,EstimateRow>();
    for(const row of Array.isArray(input.rows)?input.rows:[]){
      if(!row||typeof row.id!=="string"||!Array.isArray(row.applies_to)||!row.applies_to.includes(variant))continue;
      if(rows.has(row.id))continue; // validation below prevents ambiguous ID amounts
      rows.set(row.id,row);
    }
    return rows;
  };
  return Object.fromEntries(ESTIMATE_VARIANTS.map(variant=>{
    const before=a.variants[variant],after=b.variants[variant];
    const old=scope(previous,variant),now=scope(current,variant);
    const priced=(result:EstimateResult)=>{
      const duplicate=new Set(result.issues.filter(i=>i.code==="duplicate_id").map(i=>i.rowId));
      return new Map(result.variants[variant].rows.filter(line=>!duplicate.has(line.row.id)).map(line=>[line.row.id,line]));
    };
    const x=priced(a),y=priced(b);
    const rows:RevisionLine[]=[];
    for(const id of new Set([...old.keys(),...now.keys()])){
      const p=old.get(id),q=now.get(id),pLine=x.get(id),qLine=y.get(id);
      const beforeCost=p?pLine?.lineCost??null:0,afterCost=q?qLine?.lineCost??null:0;
      const changes:string[]=[];
      if(!p||!q)changes.push("Zakres wariantu");
      if(p&&q){
        for(const [key,label] of Object.entries(fieldLabels) as [keyof typeof fieldLabels,string][]){
          if(scalar(p[key])!==scalar(q[key]))changes.push(label);
        }
        if(JSON.stringify(p.historical_deduction??null)!==JSON.stringify(q.historical_deduction??null))changes.push("Korekta historyczna");
        if(JSON.stringify(p.material_purchase_basis??null)!==JSON.stringify(q.material_purchase_basis??null))changes.push("Historyczna cena materiału i dostawa");
        if(JSON.stringify(p.cost_recipe??null)!==JSON.stringify(q.cost_recipe??null))changes.push("Receptura materiału i robocizny");
        if(JSON.stringify(p.equipment_plan??null)!==JSON.stringify(q.equipment_plan??null))changes.push("Kalkulacja sprzętu");
        if(JSON.stringify(p.transport_plan??null)!==JSON.stringify(q.transport_plan??null))changes.push("Kalkulacja transportu i odbioru");
        if(JSON.stringify(p.soil_balance??null)!==JSON.stringify(q.soil_balance??null))changes.push("Bilans mas ziemnych");
        if(JSON.stringify(p.dewatering_plan??null)!==JSON.stringify(q.dewatering_plan??null))changes.push("Kalkulacja odwodnienia");
        if([...p.applies_to].sort().join(",")!==[...q.applies_to].sort().join(","))changes.push("Przypisanie wariantów");
        if(previous.labor_rate!==current.labor_rate&&(p.labor_hours>0||q.labor_hours>0))changes.push("Stawka robocizny");
        if(beforeCost!==afterCost&&!changes.length)changes.push("Wartość pozycji");
      }
      if(!changes.length)continue;
      rows.push({id,label:q?.label??p?.label??id,kind:!p?"Dodano":!q?"Usunięto":"Zmieniono",
        changes,beforeQuantity:p?.quantity??null,afterQuantity:q?.quantity??null,beforeUnit:p?.unit??null,afterUnit:q?.unit??null,
        beforeUnitCost:pLine?.unitCost??null,afterUnitCost:qLine?.unitCost??null,beforeCost,afterCost,delta:difference(beforeCost,afterCost)});
    }
    return [variant,{variant,rows,beforeDirect:before.directCost,afterDirect:after.directCost,directDelta:difference(before.directCost,after.directCost),beforeOffer:before.total,afterOffer:after.total,offerDelta:difference(before.total,after.total)}];
  })) as Record<EstimateVariant,VariantComparison>;
}
