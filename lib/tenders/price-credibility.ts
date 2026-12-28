import type {EstimateRow,EstimateLine} from "./estimates";
const fold=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
export type PriceBasis="missing"|"historical"|"estimate"|"supplier_declared"|"other";
type Dated={date:string|null;ambiguous:boolean;ageDays:number|null};
function referenceDate(raw:string,now:Date):Dated{
 const dates=new Set<string>();
 for(const m of raw.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b|\b(\d{2})[.]([0-1]\d)[.](20\d{2})\b/gu)){
  const value=m[1]?`${m[1]}-${m[2]}-${m[3]}`:`${m[6]}-${m[5]}-${m[4]}`,ms=Date.parse(value+"T00:00:00Z");
  if(Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value)dates.add(value);
 }
 if(dates.size!==1)return {date:null,ambiguous:dates.size>1,ageDays:null};
 const date=[...dates][0],dateMs=Date.parse(date+"T00:00:00Z"),dayNow=Date.parse(now.toISOString().slice(0,10)+"T00:00:00Z");
 return {date,ambiguous:false,ageDays:Number.isFinite(dayNow)&&dateMs<=dayNow?Math.floor((dayNow-dateMs)/86400000):null};
}
/** A saved reference is a declaration, not a verified supplier quote. Proceed
 * conservatively if words conflict, if date is missing or if rate is a model. */
export function priceBasisOf(reference:string|null|undefined,now=new Date()){
 const raw=reference?.trim()??"",n=fold(raw);
 const dated=referenceDate(raw,Number.isFinite(now.valueOf())?now:new Date(0));
 let basis:PriceBasis;
 if(!raw)basis="missing";
 else if(/\b(?:historyczn\w*|archiwaln\w*|poprzedni\w* kosztorys\w*|wczesniejsz\w* kosztorys\w*|nie aktualn\w* ofert\w*)\b/u.test(n))basis="historical";
 else if(/\b(?:szacunk\w*|modelow\w*|budzetow\w*|orientacyjn\w*|rezerw\w*|zalozeni\w*|nie (?:jest|stanowi) (?:to )?ofert\w*|do potwierdzenia)\b/u.test(n))basis="estimate";
 else if(/\b(?:ofert\w* dostawc\w*|ofert\w* handlow\w*|wycen\w* dostawc\w*|ofert\w* nr|faktur\w* nr)\b/u.test(n))basis="supplier_declared";
 else basis="other";
 return {basis,...dated,old:dated.ageDays!==null&&dated.ageDays>90};
}
export type PriceReviewRow={id:string;label:string;reference:string|null;priceReference:string|null;lineCost:number|null;quantity:number;unit:string;basis:PriceBasis;date:string|null;ambiguous:boolean;ageDays:number|null;old:boolean};
export function reviewPriceCredibility(rows:readonly EstimateRow[],priced:readonly EstimateLine[],now=new Date()){
 const full=rows.filter(r=>r.applies_to.includes("full")),index=new Map<string,EstimateLine>(),badIds=new Set<string>();
 for(const l of priced){if(index.has(l.row.id))badIds.add(l.row.id);index.set(l.row.id,l);}
 const counts=new Map<string,number>();for(const r of full)counts.set(r.id,(counts.get(r.id)??0)+1);
 const items:PriceReviewRow[]=[];
 for(const r of full){if(counts.get(r.id)!==1||badIds.has(r.id))continue;const l=index.get(r.id),value=l&&Number.isFinite(l.lineCost)&&r.pricing_state!=="pending"?l.lineCost:null;
  items.push({id:r.id,label:r.label,reference:r.reference??null,priceReference:r.price_reference??null,lineCost:value,quantity:r.quantity,unit:r.unit,...priceBasisOf(r.price_reference,now)});}
 const groups=(["missing","historical","estimate","supplier_declared","other"] as const).map(b=>{const a=items.filter(x=>x.basis===b);return {basis:b,count:a.length,priced:a.filter(x=>x.lineCost!==null).length,pending:a.filter(x=>x.lineCost===null).length,net:Math.round(a.reduce((s,x)=>s+Math.round((x.lineCost??0)*100),0))/100,old:a.filter(x=>x.old).length,undated:a.filter(x=>x.date===null||x.ageDays===null).length};});
 const uncertain=items.filter(x=>x.basis!=="supplier_declared"||x.ageDays===null||x.old||x.ambiguous||x.lineCost===null).sort((a,b)=>(b.lineCost??-1)-(a.lineCost??-1)||a.id.localeCompare(b.id));
 return {groups,rows:uncertain.slice(0,25),uncertainCount:uncertain.length,totalRows:full.length,pricedRows:items.filter(x=>x.lineCost!==null).length,partial:full.length!==items.length||items.some(x=>x.lineCost===null),excluded:full.length-items.length};
}
