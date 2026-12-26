import {calculateCostRecipe,costRecipeMatches} from "./cost-recipe";
import type {EstimateInput,EstimateRow} from "./estimates";
import {INDUSTRY_CATALOG,isIndustry,type Industry} from "./industries";
import {validPurchaseDate} from "./material-purchase-basis";
import {money} from "./market-comparison";

export const SUPPLY_REQUEST_KEY="supply_request_book";
export const SUPPLY_PACK_LIMIT=10,SUPPLY_LINE_LIMIT=24,SUPPLY_REPLY_LIMIT=8;
type ScopeLine={rowId:string;rowLabel:string;reference:string;documentRevision:string;materialIndex:number|null;name:string;unit:string;required:number;purchased:number;basis:string;mode:"recipe"|"manual"};
type Reply={id:string;supplier:string;source:string;received:string;expires:string|null;coverage:"full"|"partial"|"unknown";scope:string;amount:number|null;priceType:"net"|"gross"|null;recordedAt:string;recordedBy:string};
export type SupplyPack={id:string;name:string;industry:Industry;revision:number;documentKey:string;lines:ScopeLine[];recordedAt:string;recordedBy:string;replies:Reply[]};
export type SupplyBook={schema:1;packs:SupplyPack[]};
export type SupplySelection={rowId:string;materialIndex:number}|{rowId:string;materialIndex:null;name:string;unit:string;required:number;purchased:number;basis:string};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const txt=(x:unknown,max:number,min=1):x is string=>typeof x==="string"&&x.length<=max&&x.trim().length>=min&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const pos=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0.000001&&x<=1e12;
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const stamp=(x:unknown):x is string=>txt(x,40)&&Number.isFinite(Date.parse(x));
const norm=(s:string)=>s.normalize("NFC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const lineKey=(l:ScopeLine)=>JSON.stringify([l.rowId,l.materialIndex,l.mode==="manual"?norm(l.name):"",l.mode==="manual"?norm(l.unit):""]);
function validLine(x:unknown):x is ScopeLine{
 return obj(x)&&exact(x,["rowId","rowLabel","reference","documentRevision","materialIndex","name","unit","required","purchased","basis","mode"])&&txt(x.rowId,100)&&txt(x.rowLabel,250)&&txt(x.reference,500,0)&&txt(x.documentRevision,250,0)&&txt(x.name,150)&&txt(x.unit,30)&&pos(x.required)&&pos(x.purchased)&&x.purchased>=x.required&&txt(x.basis,300)&&((x.mode==="recipe"&&integer(x.materialIndex,0,11))||(x.mode==="manual"&&x.materialIndex===null));
}
function validReply(x:unknown):x is Reply{
 return obj(x)&&exact(x,["id","supplier","source","received","expires","coverage","scope","amount","priceType","recordedAt","recordedBy"])&&uuid(x.id)&&txt(x.supplier,150)&&txt(x.source,300)&&typeof x.received==="string"&&validPurchaseDate(x.received)&&(x.expires===null||typeof x.expires==="string"&&validPurchaseDate(x.expires))&&["full","partial","unknown"].includes(String(x.coverage))&&txt(x.scope,500)&&((x.amount===null&&x.priceType===null)||(typeof x.amount==="number"&&(money(x.amount)??0)>0&&(x.priceType==="net"||x.priceType==="gross")))&&stamp(x.recordedAt)&&uuid(x.recordedBy);
}
export function readSupplyBook(checklist:unknown):SupplyBook|null{
 if(!obj(checklist)||!Object.hasOwn(checklist,SUPPLY_REQUEST_KEY))return {schema:1,packs:[]};
 const b=checklist[SUPPLY_REQUEST_KEY];if(!obj(b)||!exact(b,["schema","packs"])||b.schema!==1||!Array.isArray(b.packs)||b.packs.length>SUPPLY_PACK_LIMIT)return null;
 const ids=new Set<string>();for(const p of b.packs){
  if(!obj(p)||!exact(p,["id","name","industry","revision","documentKey","lines","recordedAt","recordedBy","replies"])||!uuid(p.id)||ids.has(p.id)||!txt(p.name,150)||!isIndustry(p.industry)||!integer(p.revision,1,1e6)||!txt(p.documentKey,24000)||!stamp(p.recordedAt)||!uuid(p.recordedBy)||!Array.isArray(p.lines)||!p.lines.length||p.lines.length>SUPPLY_LINE_LIMIT||!p.lines.every(validLine)||new Set(p.lines.map(lineKey)).size!==p.lines.length||!Array.isArray(p.replies)||p.replies.length>SUPPLY_REPLY_LIMIT||!p.replies.every(validReply)||new Set(p.replies.map(r=>r.id)).size!==p.replies.length)return null;
  ids.add(p.id);
 }
 return b as SupplyBook;
}
function rowBase(row:EstimateRow){
 const result={rowId:row.id,rowLabel:row.label,reference:row.reference??"",documentRevision:row.document_revision??""};
 return txt(result.rowId,100)&&txt(result.rowLabel,250)&&txt(result.reference,500,0)&&txt(result.documentRevision,250,0)&&pos(row.quantity)&&Array.isArray(row.applies_to)&&row.applies_to.includes("full")?result:null;
}
export function recipeSupplyLines(row:EstimateRow):ScopeLine[]{
 const base=rowBase(row),recipe=row.cost_recipe,calc=recipe&&costRecipeMatches(recipe,row)?calculateCostRecipe(recipe):null;
 if(!base||!recipe||!calc)return [];
 return recipe.materials.flatMap((m,i)=>{
  const c=calc.materials[i],line:ScopeLine={...base,materialIndex:i,name:m.name,unit:m.unit,required:c.required,purchased:c.purchased,basis:m.source,mode:"recipe"};
  return validLine(line)?[line]:[];
 });
}
export function buildSupplyPack(raw:unknown,input:EstimateInput,documentKey:string,actor:string,at:string,id:string):SupplyPack|null{
 if(!obj(raw)||!exact(raw,["name","industry","revision","documentKey","selections","confirmed"])||!txt(raw.name,150)||!isIndustry(raw.industry)||!integer(raw.revision,1,1e6)||input.revision!==raw.revision||raw.documentKey!==documentKey||!txt(documentKey,24000)||raw.confirmed!==true||!Array.isArray(raw.selections)||!raw.selections.length||raw.selections.length>SUPPLY_LINE_LIMIT||!Array.isArray(input.rows)||input.rows.length>750||!uuid(actor)||!uuid(id)||!stamp(at))return null;
 const lines:ScopeLine[]=[];
 for(const x of raw.selections){
  if(!obj(x)||!txt(x.rowId,100))return null;
  const rows=input.rows.filter(r=>r.id===x.rowId);if(rows.length!==1)return null;const row=rows[0],base=rowBase(row);if(!base)return null;
  if(integer(x.materialIndex,0,11)&&exact(x,["rowId","materialIndex"])){const line=recipeSupplyLines(row).find(l=>l.materialIndex===x.materialIndex);if(!line)return null;lines.push(line);}
  else if(x.materialIndex===null&&exact(x,["rowId","materialIndex","name","unit","required","purchased","basis"])){
   // Manual separately attested quantities are only allowed for a row without an existing valid recipe.
   if(recipeSupplyLines(row).length||row.cost_recipe)return null;
   const line={...base,materialIndex:null,name:x.name,unit:x.unit,required:x.required,purchased:x.purchased,basis:x.basis,mode:"manual"};
   if(!validLine(line))return null;lines.push(line);
  }else return null;
 }
 if(new Set(lines.map(lineKey)).size!==lines.length)return null;
 return {id,name:raw.name.trim(),industry:raw.industry,revision:raw.revision,documentKey,lines,recordedAt:at,recordedBy:actor,replies:[]};
}
export function supplyCurrent(p:SupplyPack,revision:number,documentKey:string|null,pending:number){return revision===p.revision&&documentKey===p.documentKey&&pending===0;}
export function duplicateSupplyPack(book:SupplyBook,pack:SupplyPack){
 return book.packs.some(p=>p.revision===pack.revision&&p.documentKey===pack.documentKey&&p.industry===pack.industry&&norm(p.name)===norm(pack.name)&&JSON.stringify([...p.lines].sort((a,b)=>lineKey(a).localeCompare(lineKey(b))))===JSON.stringify([...pack.lines].sort((a,b)=>lineKey(a).localeCompare(lineKey(b)))));
}
export function appendSupplyReply(book:SupplyBook,packId:unknown,raw:unknown,actor:string,at:string,id:string,today:string):SupplyBook|null{
 const p=book.packs.find(p=>p.id===packId);if(!p||p.replies.length>=SUPPLY_REPLY_LIMIT||!obj(raw)||!exact(raw,["supplier","source","received","expires","coverage","scope","amount","priceType","confirmed"])||raw.confirmed!==true)return null;
 const {confirmed: reviewed,...rest}=raw;void reviewed;
 const r={...rest,id,recordedAt:at,recordedBy:actor};
 if(!validReply(r)||r.received>today||p.replies.some(x=>x.id===r.id||norm(x.supplier)===norm(r.supplier)&&norm(x.source)===norm(r.source)&&x.received===r.received))return null;
 return {...book,packs:book.packs.map(x=>x.id===p.id?{...x,replies:[...x.replies,r]}:x)};
}
export const replyValidity=(reply:Reply,today:string)=>reply.expires===null?"Nieustalona ważność":reply.expires<today?"Wygasła":"Ważna według wpisanej daty";
export function supplyDraft(p:SupplyPack){
 // No stored internal price, productivity, mark-up, calculation source, internal notes or supplier response.
 // Do not aggregate unrelated components, or convert units automatically.
 return ["Dzień dobry,","proszę o ofertę cenową na dostawę poniższych materiałów ("+INDUSTRY_CATALOG[p.industry]+").","",
 ...p.lines.map((l,i)=>[i+1+". "+l.name,"   Ilość do wyceny: "+l.purchased+" "+l.unit,"   Zapotrzebowanie według zestawienia: "+l.required+" "+l.unit].join("\n")),
 "","Proszę podać cenę netto, VAT i brutto, dostępność, termin dostawy, warunki transportu (osobno, jeżeli nie jest w cenie), ważność oferty oraz ewentualne minimalne ilości i zamienniki. Proszę również wyraźnie wskazać odstępstwa od wskazanego zakresu.","Z poważaniem"].join("\n");
}
