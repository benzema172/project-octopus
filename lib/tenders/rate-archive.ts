import {rateSimilarity,RATE_PREVIEW_RESULTS,type RateSimilarity} from "./rate-preview";
export const RATE_ARCHIVE_KIND="historical_rate_archive_imported",RATE_ARCHIVE_LIMIT=30,RATE_ARCHIVE_BYTES=2_000_000;
export const ARCHIVE_BASES={direct_components:"Pełniejszy koszt bezpośredni pozycji",direct_material_labor_equipment_services:"M+R+sprzęt+usługi (transport i utylizacja nierozdzielone)",materials_labor_only:"Tylko materiał i robocizna",materials_labor_only_specialist:"Tylko materiał i robocizna, w tym specjalistyczna"} as const;
type Basis=keyof typeof ARCHIVE_BASES;
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const text=(x:unknown,max:number,empty=false)=>typeof x==="string"&&x.length<=max&&!/[\x00-\x1f\x7f]/u.test(x)&&(empty||!!x.trim())?x.trim():null;
const num=(x:unknown):number|null=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=100_000_000_000?x:null;
const date=(x:unknown)=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+"T00:00:00Z"))&&new Date(x+"T00:00:00Z").toISOString().slice(0,10)===x?x:null;
const basis=(x:unknown):x is Basis=>typeof x==="string"&&Object.hasOwn(ARCHIVE_BASES,x);
export type ArchiveSource={caseTitle:string;reference:string;estimateDate:string;sourceFile:string;sourceSha256:string;sourceSheet:string;priceBasis:Basis};
export type ArchiveRow={sourceRow:number;positionId:string;label:string;unit:string;quantity:number;unitPriceNet:number;linePriceNet:number;material:number;laborHours:number;laborRate:number;specialistHours:number|null;specialistRate:number|null;equipment:number|null;transport:number|null;disposal:number|null;other:number|null;sourceReference:string;notes:string};
export type ArchiveBatch=ArchiveSource&{rows:ArchiveRow[];status:"historical_estimate_not_offer"};
function source(raw:unknown):ArchiveSource|null{
 const r=obj(raw);if(!r)return null;
 const caseTitle=text(r.caseTitle,350),reference=text(r.reference,250),estimateDate=date(r.estimateDate),sourceFile=text(r.sourceFile,200),sourceSheet=text(r.sourceSheet,100);
 if(!caseTitle||!reference||!estimateDate||!sourceFile||!sourceSheet||typeof r.sourceSha256!=="string"||!(/^[a-f0-9]{64}$/).test(r.sourceSha256)||!basis(r.priceBasis))return null;
 return {caseTitle,reference,estimateDate,sourceFile,sourceSha256:r.sourceSha256,sourceSheet,priceBasis:r.priceBasis};
}
function row(raw:unknown,b:Basis):ArchiveRow|null{
 const r=obj(raw);if(!r)return null;
 const positionId=text(r.positionId,100),label=text(r.label,1000),unit=text(r.unit,24),sourceReference=text(r.sourceReference,500,true),notes=text(r.notes,1000,true);
 const quantity=num(r.quantity),unitPriceNet=num(r.unitPriceNet),linePriceNet=num(r.linePriceNet),material=num(r.material),laborHours=num(r.laborHours),laborRate=num(r.laborRate);
 if(!Number.isSafeInteger(r.sourceRow)||Number(r.sourceRow)<1||Number(r.sourceRow)>100000||!positionId||!label||!unit||sourceReference===null||notes===null||quantity===null||quantity<=0||unitPriceNet===null||unitPriceNet<=0||linePriceNet===null||material===null||laborHours===null||laborRate===null||!laborRate)return null;
 const nullable=["specialistHours","specialistRate","equipment","transport","disposal","other"] as const;
 if(nullable.some(k=>r[k]!==null&&num(r[k])===null))return null;
 const specialistHours=num(r.specialistHours),specialistRate=num(r.specialistRate),equipment=num(r.equipment),transport=num(r.transport),disposal=num(r.disposal),other=num(r.other);
 if(b==="direct_components"&&(equipment===null||transport===null||disposal===null||other===null)||b==="direct_material_labor_equipment_services"&&(equipment===null||other===null||transport!==null||disposal!==null)||b.startsWith("materials_labor_only")&&[equipment,transport,disposal,other].some(x=>x!==null))return null;
 if(b==="materials_labor_only_specialist"&&(specialistHours===null||specialistRate===null||specialistRate<=0)||b!=="materials_labor_only_specialist"&&(specialistHours!==null||specialistRate!==null))return null;
 const calculated=material+laborHours*laborRate+(specialistHours??0)*(specialistRate??0)+(equipment??0)+(transport??0)+(disposal??0)+(other??0);
 if(!Number.isFinite(calculated)||Math.abs(calculated-unitPriceNet)>0.0200001||Math.abs(quantity*unitPriceNet-linePriceNet)>0.0600001)return null;
 return {sourceRow:Number(r.sourceRow),positionId,label,unit,quantity,unitPriceNet,linePriceNet,material,laborHours,laborRate,specialistHours,specialistRate,equipment,transport,disposal,other,sourceReference,notes};
}
export function archiveKey(s:ArchiveSource){return s.sourceSha256+":"+s.sourceSheet;}
export function readArchiveBatch(raw:unknown):ArchiveBatch|null{
 const x=obj(raw),s=source(raw);if(!x||!s||x.status!=="historical_estimate_not_offer"||!Array.isArray(x.rows)||!x.rows.length||x.rows.length>750)return null;
 const rows:ArchiveRow[]=[],seen=new Set<number>();
 for(const rawRow of x.rows){const r=row(rawRow,s.priceBasis);if(!r||seen.has(r.sourceRow))return null;seen.add(r.sourceRow);rows.push(r);}
 return {...s,rows,status:"historical_estimate_not_offer"};
}
/** Import generated JSON with exact source manifest, unique physical sheet rows and reconciliation.
 * No parsing of original workbook formulas in the browser, no unconfirmed source relabeling. */
export function parseArchiveFile(raw:unknown,now=new Date()):ArchiveBatch[]|null{
 const x=obj(raw);if(!x||x.schema!=="tenderloop-historical-estimates-v1"||!Array.isArray(x.sources)||!Array.isArray(x.rows)||!x.sources.length||x.sources.length>10||!x.rows.length||x.rows.length>3000)return null;
 const manifest=new Map<string,Record<string,unknown>>();
 for(const src of x.sources){const o=obj(src);if(!o||typeof o.sourceSha256!=="string"||typeof o.sourceSheet!=="string"||!Number.isInteger(o.accepted)||Number(o.accepted)<1)return null;const k=o.sourceSha256+":"+o.sourceSheet;if(manifest.has(k))return null;manifest.set(k,o);}
 const groups=new Map<string,ArchiveBatch>();
 for(const rawRow of x.rows){
  const s=source(rawRow),o=obj(rawRow);if(!s||!o||s.estimateDate>now.toISOString().slice(0,10)||o.status!=="historical_estimate_not_offer")return null;
  const k=archiveKey(s),entry=manifest.get(k),r=row(rawRow,s.priceBasis);
  if(!entry||!r||entry.caseTitle!==s.caseTitle||entry.reference!==s.reference||entry.sourceFile!==s.sourceFile||entry.priceBasis!==s.priceBasis)return null;
  let batch=groups.get(k);if(!batch){batch={...s,rows:[],status:"historical_estimate_not_offer"};groups.set(k,batch);}
  if(batch.estimateDate!==s.estimateDate||batch.rows.some(p=>p.sourceRow===r.sourceRow)||batch.rows.length>=750)return null;
  batch.rows.push(r);
 }
 if(groups.size!==manifest.size||[...groups].some(([k,b])=>b.rows.length!==manifest.get(k)?.accepted))return null;
 return [...groups.values()];
}
export type ArchivedRateMatch={tenderId:string;rowId:string;tenderTitle:string;revision:null;savedAt:string;source:string;label:string;unit:string;previousLaborRate:number;quantity:number;direct:number;origin:"archive";variants:string[];similarity:RateSimilarity;documentReference:string;priceBasis:Basis;material:number;labor_hours:number;equipment:number|null;transport:number|null;disposal:number|null;other:number|null;specialistHours:number|null;specialistRate:number|null;notes:string};
export function archiveMatches(batches:readonly ArchiveBatch[],label:string,unit:string,currentRef:string|null,liveReferences:ReadonlySet<string>){
 const matches:ArchivedRateMatch[]=[];let checkedRows=0,checkedSources=0;
 const latest=new Map<string,string>();
 for(const b of batches){if(!latest.has(b.reference)||latest.get(b.reference)!<b.estimateDate)latest.set(b.reference,b.estimateDate);}
 for(const b of batches){if(b.reference===currentRef||liveReferences.has(b.reference)||latest.get(b.reference)!==b.estimateDate)continue;checkedSources++;checkedRows+=b.rows.length;
  for(const r of b.rows){const similarity=rateSimilarity(label,unit,r.label,r.unit);if(!similarity)continue;
   matches.push({tenderId:"archive:"+archiveKey(b),rowId:String(r.sourceRow),tenderTitle:b.caseTitle+" · "+b.reference,revision:null,savedAt:b.estimateDate+"T12:00:00Z",source:b.sourceFile+" · "+b.sourceSheet+" · wiersz "+r.sourceRow,label:r.label,unit:r.unit,previousLaborRate:r.laborRate,quantity:r.quantity,direct:r.unitPriceNet,origin:"archive",variants:[],similarity,documentReference:r.positionId+(r.sourceReference?" · "+r.sourceReference:""),priceBasis:b.priceBasis,material:r.material,labor_hours:r.laborHours,equipment:r.equipment,transport:r.transport,disposal:r.disposal,other:r.other,specialistHours:r.specialistHours,specialistRate:r.specialistRate,notes:r.notes});
  }
 }
 matches.sort((a,b)=>b.similarity.score-a.similarity.score||Date.parse(b.savedAt)-Date.parse(a.savedAt)||a.rowId.localeCompare(b.rowId));
 return {matches:matches.slice(0,RATE_PREVIEW_RESULTS),matched:matches.length,checkedRows,checkedSources};
}
