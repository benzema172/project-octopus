export const MATRIX_FIELDS={references:"Referencje i doświadczenie",permissions:"Uprawnienia",insurance:"Polisa OC",personnel:"Personel i dyspozycyjność",wadium:"Wadium i zabezpieczenie"} as const;
export type MatrixField=keyof typeof MATRIX_FIELDS;
export type MatrixDecision="unknown"|"met"|"not_met"|"not_applicable";
export type MatrixRow={requirement:string;source:string;companyEvidence:string;decision:MatrixDecision};
export type MatrixRows=Record<MatrixField,MatrixRow>;
export const MATRIX_DECISIONS={unknown:"Nie ustalono",met:"Spełniamy",not_met:"Nie spełniamy",not_applicable:"Nie dotyczy"} as const;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const clean=(v:unknown,max:number):string|null=>typeof v==="string"&&v.trim().length<=max?v.trim():null;
export function emptyMatrix():MatrixRows{return Object.fromEntries(Object.keys(MATRIX_FIELDS).map(k=>[k,{requirement:"",source:"",companyEvidence:"",decision:"unknown"}])) as MatrixRows}
export function parseQualificationMatrix(v:unknown):MatrixRows|null{
 const raw=object(v), keys=Object.keys(MATRIX_FIELDS) as MatrixField[];
 if(Object.keys(raw).length!==keys.length||keys.some(k=>!Object.hasOwn(raw,k)))return null;
 const rows=emptyMatrix();
 for(const k of keys){
  const row=object(raw[k]),requirement=clean(row.requirement,600),source=clean(row.source,300),companyEvidence=clean(row.companyEvidence,600),decision=row.decision;
  if(Object.keys(row).length!==4||requirement===null||source===null||companyEvidence===null||typeof decision!=="string"||!Object.hasOwn(MATRIX_DECISIONS,decision))return null;
  if(decision!=="unknown"&&(!requirement||!source||!companyEvidence))return null;
  rows[k]={requirement,source,companyEvidence,decision:decision as MatrixDecision};
 }
 return rows;
}
export function readQualificationMatrix(checklist:unknown):{rows:MatrixRows;recordedAt:string|null}{
 const record=object(object(checklist).qualification_matrix);
 return {rows:parseQualificationMatrix(record.rows)??emptyMatrix(),recordedAt:typeof record.recorded_at==="string"&&Number.isFinite(Date.parse(record.recorded_at))?record.recorded_at:null};
}
export function countMatrix(rows:MatrixRows){const values=Object.values(rows);return {met:values.filter(x=>x.decision==="met").length,notMet:values.filter(x=>x.decision==="not_met").length,unknown:values.filter(x=>x.decision==="unknown").length,notApplicable:values.filter(x=>x.decision==="not_applicable").length}}
