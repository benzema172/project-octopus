import type {EstimateVariant} from "./estimates";
type Row={id:string;label:string;applies_to:readonly string[]};
export type VariantTarget={state:"none"}|{state:"present"|"absent";id:string;label:string}|{state:"missing";id:string};
/** Resolve only the exact row identity. Never substitute a similar label or
 * nearest row, especially when switching between estimate scopes. */
export function resolveEstimateVariantTarget(rows:readonly Row[],variant:EstimateVariant,id:string|null|undefined):VariantTarget{
 if(!id)return {state:"none"};
 const matches=rows.filter(row=>row.id===id);
 if(matches.length!==1)return {state:"missing",id};
 const row=matches[0];
 return {state:row.applies_to.includes(variant)?"present":"absent",id:row.id,label:row.label};
}
