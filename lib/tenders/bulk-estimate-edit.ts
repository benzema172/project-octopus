import {calculateEstimates,ESTIMATE_VARIANTS,type EstimateInput,type EstimateRow,type EstimateVariant,type EstimateResult} from "./estimates";

export const BULK_FIELDS=["material","labor_hours","equipment","transport","disposal","other","quantity"] as const;
export type BulkField=typeof BULK_FIELDS[number];
export const BULK_FIELD_LABELS:Record<BulkField,string>={material:"Materiał (zł/j.m.)",labor_hours:"Robocizna (r-g/j.m.)",equipment:"Sprzęt (zł/j.m.)",transport:"Transport (zł/j.m.)",disposal:"Utylizacja (zł/j.m.)",other:"Inne (zł/j.m.)",quantity:"Ilość (obmiar)"};
export type BulkOperation={field:BulkField;mode:"percent"|"set";value:number};
export const BULK_LIMIT=750;
const RICH_FIELDS=["cost_recipe","material_purchase_basis","equipment_plan","transport_plan","soil_balance","dewatering_plan","shared_cost_basis"] as const;
export function bulkEstimateBlock(row:EstimateRow):string|null{
 if(row.historical_deduction)return "Korekta z archiwum – zachowaj źródłową ilość i stawki.";
 if(RICH_FIELDS.some(field=>row[field]!==undefined&&row[field]!==null&&row[field]!==""))return "Pozycja ma powiązaną podstawę kosztu lub wspólny koszt. Edytuj ją indywidualnie.";
 if(typeof row.id!=="string"||!row.id.trim()||typeof row.label!=="string"||!row.label.trim()||typeof row.unit!=="string"||!row.unit.trim()||!["boq","design","added"].includes(row.source)||!Array.isArray(row.applies_to)||!row.applies_to.length||new Set(row.applies_to).size!==row.applies_to.length||row.applies_to.some(v=>!ESTIMATE_VARIANTS.includes(v as EstimateVariant)))return "Nieprawidłowa pozycja lub brak wariantu.";
 if(BULK_FIELDS.some(k=>typeof row[k]!=="number"||!Number.isFinite(row[k])||row[k]<0))return "Pozycja zawiera nieprawidłowe wartości.";
 return null;
}
type Change={id:string;label:string;before:number;after:number;variants:string[]};
type Preview={ok:true;next:EstimateInput;changes:Change[];before:EstimateResult;after:EstimateResult;resetScope:boolean};
type Rejected={ok:false;reason:string;blocked?:{id:string;label:string;why:string}[]};
function operationValid(op:BulkOperation){return BULK_FIELDS.includes(op.field)&&["percent","set"].includes(op.mode)&&Number.isFinite(op.value)&&(op.mode==="percent"?op.value>=-100&&op.value<=500:op.value>=0&&op.value<=1e9);}
const severe=new Set(["invalid_value","invalid_input","missing_value","duplicate_id"]);
const signature=(x:EstimateResult["issues"][number])=>JSON.stringify([x.code,x.path,x.rowId??null,x.variant??null]);
export function previewBulkEstimateEdit(input:EstimateInput,variant:EstimateVariant,ids:readonly string[],op:BulkOperation):Preview|Rejected{
 if(!ESTIMATE_VARIANTS.includes(variant)||!operationValid(op))return {ok:false,reason:"Podaj poprawną wartość: zmiana od −100% do +500% lub nieujemna wartość maks. 1 mld."};
 if(!ids.length||ids.length>BULK_LIMIT||new Set(ids).size!==ids.length)return {ok:false,reason:"Zaznacz od 1 do 750 różnych pozycji."};
 const selected=new Set(ids),rows=input.rows;
 const affected=rows.filter(row=>selected.has(row.id));
 if(affected.length!==ids.length||new Set(affected.map(row=>row.id)).size!==ids.length||affected.some(row=>!Array.isArray(row.applies_to)||!row.applies_to.includes(variant)))return {ok:false,reason:"Zaznaczenie nie odpowiada bieżącym pozycjom tego wariantu. Wybierz ponownie."};
 const before=calculateEstimates(input);
 const invalidIds=new Set(before.issues.filter(issue=>severe.has(issue.code)&&issue.rowId).map(issue=>issue.rowId));
 const pendingIds=new Set(before.variants[variant].pendingRows.map(row=>row.id));
 const replacements=new Map<string,EstimateRow>(),changes:Change[]=[],blocked:NonNullable<Rejected["blocked"]>=[];
 for(const row of affected){
  const why=bulkEstimateBlock(row)??(invalidIds.has(row.id)?"Pozycja ma błędy walidacji. Napraw ją indywidualnie.":null);if(why){blocked.push({id:row.id,label:row.label,why});continue;}
  const initial=row[op.field],raw=op.mode==="set"?op.value:initial*(1+op.value/100);
  const after=Math.round(raw*1e6)/1e6;
  if(!Number.isFinite(after)||after<0||after>1e9||op.field==="quantity"&&after<=0){blocked.push({id:row.id,label:row.label,why:"Wynik wykracza poza bezpieczny zakres. Ilość musi być dodatnia."});continue;}
  if(initial===after)continue;
  const adjustment="Korekta zbiorcza (ręczna): "+BULK_FIELD_LABELS[op.field]+" "+initial+" → "+after+".";
  const note=[row.note,adjustment].filter(Boolean).join("\n");
  const priceReference=op.field==="quantity"?row.price_reference:[row.price_reference,(row.price_reference?"Podstawa przed korektą; ":"")+"Ręczna korekta "+BULK_FIELD_LABELS[op.field]].filter(Boolean).join(" | ");
  if(note.length>4000||typeof priceReference==="string"&&priceReference.length>2000){blocked.push({id:row.id,label:row.label,why:"Brak miejsca na zachowanie wcześniejszych uwag lub podstawy ceny. Edytuj indywidualnie."});continue;}
  // Pending remains pending, no price verification is fabricated. Existing
  // confirmed/legacy values receive an explicit manual correction note.
  replacements.set(row.id,{...row,[op.field]:after,note,price_reference:priceReference,...(pendingIds.has(row.id)?{pricing_state:"pending" as const}:{})});
  changes.push({id:row.id,label:row.label,before:initial,after,variants:[...row.applies_to]});
 }
 if(blocked.length)return {ok:false,reason:"Nie wykonano żadnej zmiany. Usuń z zaznaczenia pozycje wymagające indywidualnej edycji.",blocked};
 if(!changes.length)return {ok:false,reason:"Wybrane wartości nie zmieniłyby żadnej pozycji."};
 const resetScope=changes.some(change=>change.variants.includes("full"));
 const next={...input,scope_checks:resetScope?{}:input.scope_checks,rows:rows.map(row=>replacements.get(row.id)??row)};
 const after=calculateEstimates(next);
 const previous=new Set(before.issues.filter(issue=>severe.has(issue.code)).map(signature));
 if(after.issues.some(issue=>severe.has(issue.code)&&!previous.has(signature(issue))))return {ok:false,reason:"Zmiana wprowadziłaby nieprawidłowe wartości lub niebezpieczną kalkulację. Nie zmieniono wyceny."};
 return {ok:true,next,changes,before,after,resetScope};
}
