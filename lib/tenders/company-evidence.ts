import {validPurchaseDate} from "./material-purchase-basis";
import {money} from "./market-comparison";
export const COMPANY_EVIDENCE_TYPES={reference:"Referencje i doświadczenie",qualification:"Uprawnienia i kwalifikacje",insurance:"Polisa OC",personnel:"Personel (bez danych osobowych)",registration:"Dokument rejestrowy",financial:"Zdolność finansowa / zabezpieczenia",other:"Inne dowody"} as const;
export type CompanyEvidenceType=keyof typeof COMPANY_EVIDENCE_TYPES;
export type ReferenceWork={workIdentifier:string|null;completedOn:string|null;valueGross:number|null;valuedScope:string|null};
export type CompanyEvidence={id:string;type:CompanyEvidenceType;title:string;issuer:string;reference:string;scope:string;issuedOn:string|null;validity:"dated"|"no_expiry"|"unknown";validUntil:string|null;valueNet:number|null;source:string;reviewed:boolean;archived:boolean;referenceWork?:ReferenceWork};
export type CompanyEvidenceState={revision:number;records:CompanyEvidence[]};
export const COMPANY_EVIDENCE_LIMIT=60, COMPANY_EVIDENCE_BYTES=100000;
const object=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const txt=(x:unknown,min:number,max:number):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(x);
const key=(s:string)=>s.normalize("NFC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const keys=["id","type","title","issuer","reference","scope","issuedOn","validity","validUntil","valueNet","source","reviewed","archived"];
export function parseCompanyEvidence(value:unknown):CompanyEvidence[]|null{
 if(!Array.isArray(value)||value.length>COMPANY_EVIDENCE_LIMIT)return null;
 const result:CompanyEvidence[]=[],ids=new Set<string>(),refs=new Set<string>();
 for(const raw of value){
  const r=object(raw);if(!r||!(exact(r,keys)||exact(r,[...keys,"referenceWork"]))||typeof r.id!=="string"||!uuid.test(r.id)||ids.has(r.id)||typeof r.type!=="string"||!Object.hasOwn(COMPANY_EVIDENCE_TYPES,r.type)||!txt(r.title,3,150)||!txt(r.issuer,2,150)||!txt(r.reference,1,100)||!txt(r.scope,3,500)||!txt(r.source,3,300)||typeof r.reviewed!=="boolean"||typeof r.archived!=="boolean"||(r.issuedOn!==null&&!validPurchaseDate(r.issuedOn))||(r.validity!=="dated"&&r.validity!=="no_expiry"&&r.validity!=="unknown")||(r.validity==="dated"?!validPurchaseDate(r.validUntil):r.validUntil!==null)||(r.valueNet!==null&&money(r.valueNet)===null))return null;
  if(r.issuedOn&&r.validUntil&&String(r.validUntil)<String(r.issuedOn))return null;
  if(Object.hasOwn(r,"referenceWork")){
   const w=object(r.referenceWork);
   if(r.type!=="reference"||!w||!exact(w,["workIdentifier","completedOn","valueGross","valuedScope"])||
    !(w.workIdentifier===null||txt(w.workIdentifier,1,100))||!(w.completedOn===null||validPurchaseDate(w.completedOn))||
    !(w.valueGross===null||money(w.valueGross)!==null)||!(w.valuedScope===null||txt(w.valuedScope,3,500))||
    (w.completedOn&&r.issuedOn&&String(w.completedOn)>String(r.issuedOn))||
    (typeof w.valueGross==="number"&&typeof r.valueNet==="number"&&w.valueGross<r.valueNet))return null;
  }
  const data={...r,title:r.title.trim(),issuer:r.issuer.trim(),reference:r.reference.trim(),scope:r.scope.trim(),source:r.source.trim()} as CompanyEvidence;
  if(data.referenceWork)data.referenceWork={...data.referenceWork,workIdentifier:data.referenceWork.workIdentifier?.trim()??null,valuedScope:data.referenceWork.valuedScope?.trim()??null};
  // No active duplicates with same category, issuer and document reference.
  const k=[data.type,key(data.issuer),key(data.reference)].join("\0");
  if(!data.archived&&refs.has(k))return null;if(!data.archived)refs.add(k);ids.add(data.id);result.push(data);
 }
 if(new TextEncoder().encode(JSON.stringify(result)).byteLength>COMPANY_EVIDENCE_BYTES-2000)return null;
 return result;
}
export function parseCompanyEvidenceState(v:unknown):CompanyEvidenceState|null{
 const x=object(v);if(!x||!exact(x,["revision","records"])||typeof x.revision!=="number"||!Number.isSafeInteger(x.revision)||x.revision<0||x.revision>=2147483647)return null;
 const records=parseCompanyEvidence(x.records);return records&&(x.revision>0||records.length===0)?{revision:x.revision,records}:null;
}
export function companyEvidenceStatus(record:CompanyEvidence,today:string){
 if(record.archived)return "archived";
 if(!validPurchaseDate(today)||!record.reviewed||!record.issuedOn||record.issuedOn>today||record.validity==="unknown")return "review";
 if(record.validity==="dated"&&record.validUntil){
  if(record.validUntil<today)return "expired";
  if(Date.parse(record.validUntil)-Date.parse(today)<=30*86400000)return "soon";
 }
 return "current";
}
export const COMPANY_EVIDENCE_STATUS={archived:"Archiwalny",review:"Do weryfikacji",expired:"Wygasły",soon:"Wygasa w ciągu 30 dni",current:"Aktualny wg zapisu"} as const;
