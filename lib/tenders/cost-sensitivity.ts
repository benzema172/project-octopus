import {calculateEstimates,type EstimateInput,type EstimateRow} from "./estimates";
import {calculateCostRecipe,costRecipeMatches} from "./cost-recipe";
import {calculateEquipmentPlan,equipmentPlanMatches} from "./equipment-plan";
import {calculateDewateringPlan,dewateringPlanMatches,duplicateDewateringRows} from "./dewatering-plan";
import {calculateTransportPlan,transportPlanMatches} from "./transport-plan";

export const SENSITIVITY_LIMIT=100;
const fail=(error:string)=>({ok:false as const,error});
const safe=(n:number)=>Number.isFinite(n)&&n>=0&&n<=1e12;
const cents=(n:number)=>{const a=n*100,f=Math.floor(a);return safe(n)&&Number.isSafeInteger(f)?f+(a-f+Math.min(1e-8,Number.EPSILON*Math.max(1,a)*4)>=0.5?1:0):NaN;};
const str=(v:unknown,n:number)=>typeof v==="string"&&!!v.trim()&&v.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export type SensitivityKind="material"|"labor"|"rental"|"fuel"|"pump"|"energy"|"operator"|"equipment"|"transport"|"disposal"|"other";
export type SensitivityBucket={id:string;rowId:string;rowLabel:string;kind:SensitivityKind;label:string;basis:string;amount:number;raw:number;roundComponent:boolean;quantityFactor:boolean;quantityLabel:string|null};
export type SensitivityLine={id:string;label:string;reference:string;documentRevision:string;unit:string;quantity:number;baseCents:number;raw:number;buckets:SensitivityBucket[];limitations:string[]};
export type SensitivityBasis={ok:true;revision:number;documentKey:string;laborRate:number;pricedSubtotalCents:number;fullCents:number|null;lines:SensitivityLine[];excluded:{id:string;label:string;reason:string}[];reviewIssues:string[]};
const mkId=(rowId:string,key:string)=>JSON.stringify([rowId,key]);
function lineBuckets(row:EstimateRow,laborRate:number,baseCents:number):SensitivityLine|null{
 const buckets:SensitivityBucket[]=[],limitations:string[]=[];
 const q=row.quantity;
 const add=(key:string,kind:SensitivityKind,label:string,basis:string,amount:number,raw=amount,roundComponent=false,quantityLabel:string|null=null)=>{
  if(amount<=0)return;
  buckets.push({id:mkId(row.id,key),rowId:row.id,rowLabel:row.label,kind,label,basis,amount,raw,roundComponent,quantityFactor:quantityLabel!==null,quantityLabel});
 };
 const material=row.material*q,labor=row.labor_hours*laborRate*q,equipment=row.equipment*q,transport=row.transport*q,disposal=row.disposal*q,other=row.other*q;
 if([material,labor,equipment,transport,disposal,other].some(n=>!safe(n)))return null;
 const recipe=row.cost_recipe,calc=recipe&&costRecipeMatches(recipe,row)?calculateCostRecipe(recipe):null;
 if(calc&&recipe){
  recipe.materials.forEach((m,i)=>{const x=calc.materials[i];add("material-"+i,"material",m.name+" ("+m.unit+")",x.purchased+" "+m.unit+" × "+m.price+" zł; "+m.source+(m.delivery==="included"?" · dostawa w cenie":" · dostawa osobno"),x.cost,x.purchased*m.price,true);});
 }else if(material>0){add("material","material","Materiał łącznie","Cena materiału/j.m. × obmiar; "+(row.price_reference||"brak odrębnej specyfikacji składników"),material);limitations.push("Materiał: brak rozpisanej receptury — tylko cała cena materiału, bez wydzielania pojedynczego produktu lub dostawy.");}
 if(labor>0)add("labor","labor","Robocizna własna",row.labor_hours*q+" r-g × "+laborRate+" zł/r-g",labor,labor,false,"Liczba r-g");
 else if(row.labor_hours>0)limitations.push("Robocizna ma zerową stawkę; zmiana procentowa nie pozwala ustalić nowej kwoty.");
 const ep=row.equipment_plan,ec=ep&&equipmentPlanMatches(ep,q,row.unit,row.equipment)?calculateEquipmentPlan(ep):null;
 const dp=row.dewatering_plan,dc=dp&&dewateringPlanMatches(dp,q,row.unit,row.equipment,row.labor_hours,row.other)?calculateDewateringPlan(dp,laborRate):null;
 if(ep&&ec){
  ep.groups.forEach((g,i)=>{const c=ec.groups[i],units=g.periodUnit==="hour"?"h":"dni";add("rent-"+i,"rental",g.label+" · najem",g.count+" × "+g.periods+" "+units+" × "+g.rate+" zł; "+g.source,c.rental,g.count*g.periods*g.rate,true,"Czas najmu ("+units+")");
   if(g.fuelMode==="separate")add("fuel-"+i,"fuel",g.label+" · paliwo","Odrębne paliwo grupy: "+g.source,c.fuel,c.fuel,true);
   else if(g.fuelMode!=="not_needed")limitations.push(g.label+": paliwo "+(g.fuelMode==="included"?"w stawce najmu — bez osobnego mnożnika":"rozliczane poza tą grupą — nie ustalono tutaj kwoty")+".");
   if(g.operatorMode==="separate")add("operator-"+i,"operator",g.label+" · operator","Odrębna usługa operatora: "+g.source,c.operator,c.operator,true);
  });
  // Mobilization is deliberately held fixed; never scale it with rental duration.
 }else if(dp&&dc){
  const g=dp.options[dp.selected],c=dc.selected,units=g.periodUnit==="hour"?"h":"dni";
  add("pump","pump",g.label+" · najem pomp / igłofiltrów",g.count+" × "+g.periods+" "+units+" × "+g.rate+" zł; "+g.source,c.rental,g.count*g.periods*g.rate,true,"Czas najmu ("+units+")");
  add("energy","energy",g.label+" · energia","Odrębna energia wybranego pakietu; "+g.source,c.energy,c.energy,true);
  add("pump-service","operator",g.label+" · usługi zewnętrzne","Łącznie montaż, obsługa i demontaż (bez własnych r-g); "+g.source,c.externalService,c.externalService,true);
  limitations.push("Zmiana czasu najmu nie zmienia automatycznie energii, mobilizacji, monitoringu, zrzutu, usług lub robocizny. Dodatkowe składniki zmień odrębnie, jeżeli są rozpisane.");
 }else if(equipment>0){add("equipment","equipment","Sprzęt łącznie","Stawka sprzętu/j.m. × obmiar; brak dokładnego planu najmu",equipment);limitations.push("Sprzęt: nie wydzielono paliwa, czasu najmu, operatora ani pomp; tylko łączna cena sprzętu.");}
 const tp=row.transport_plan,tc=tp&&transportPlanMatches(tp,q,row.unit,row.transport,row.disposal)?calculateTransportPlan(tp):null;
 if(tc&&tp){
  add("transport","transport","Przewóz (stawka bez opłat i załadunku)",(tc.trips??"brak")+" kursów; "+tp.source,tc.base,tc.base,true);
  add("disposal","disposal","Odbiór/utylizacja",tp.disposalSource,tc.disposalTotal,tc.disposalTotal,true);
  if(tc.transportTotal>0)limitations.push("Transport: nie wydzielono kosztu paliwa przewoźnika. Opłaty i załadunek pozostają bez zmian.");
 }else{
  add("transport","transport","Transport łącznie","Koszt transportu/j.m. × obmiar, bez rozdzielenia paliwa",transport);
  add("disposal","disposal","Odbiór/utylizacja łącznie","Koszt odbioru/j.m. × obmiar",disposal);
  if(transport>0)limitations.push("Transport: paliwo, kursy i opłaty nie są rozpisane osobno.");
 }
 if(!dc)add("other","other","Pozostały koszt łącznie","Pozostałe koszty/j.m. × obmiar",other);
 const raw=(row.material+row.labor_hours*laborRate+row.equipment+row.transport+row.disposal+row.other)*q;
 if(!Number.isSafeInteger(baseCents)||!safe(raw)||buckets.some(b=>!safe(b.amount)||!safe(b.raw))||buckets.reduce((s,b)=>s+b.amount,0)>raw+Math.max(1e-7,Number.EPSILON*Math.max(1,raw)*64))return null;
 return {id:row.id,label:row.label,reference:row.reference??"",documentRevision:row.document_revision??"",unit:row.unit,quantity:q,baseCents,raw,buckets,limitations};
}
export function sensitivityBasis(input:EstimateInput,key:string|null,revision:number,pending:number,current:boolean):SensitivityBasis|ReturnType<typeof fail>{
 if(!current||pending||!key||key.startsWith("unknown:")||revision<1||input.revision!==revision||!Array.isArray(input.rows)||input.rows.length>750)return fail("Potrzebujesz aktualnej zapisanej rewizji FULL i dokumentów, bez oczekujących wyjaśnień.");
 const full=calculateEstimates(input).variants.full;
 const ids=new Map<string,number>();for(const r of input.rows)ids.set(r.id,(ids.get(r.id)??0)+1);
 const duplicatePumps=new Set(duplicateDewateringRows([...full.rows.map(l=>l.row),...full.pendingRows],"full").flatMap(x=>[x.rowId,x.prior]));
 const lines:SensitivityLine[]=[],excluded:SensitivityBasis["excluded"]=[];
 for(const r of input.rows.filter(r=>r.applies_to.includes("full"))){
  const x=full.rows.find(l=>l.row.id===r.id),line=x&&ids.get(r.id)===1&&!duplicatePumps.has(r.id)?lineBuckets(r,input.labor_rate,cents(x.lineCost)):null;
  if(line)lines.push(line);else excluded.push({id:r.id,label:r.label,reason:ids.get(r.id)!>1?"Powtórzony identyfikator — brak jednoznacznego przypisania":duplicatePumps.has(r.id)?"Powtórzone odwodnienie tej samej strefy — oba pakiety wymagają rozstrzygnięcia":"Brak potwierdzonego kosztu lub poprawnego rozbicia"});
 }
 const pricedSubtotalCents=lines.reduce((s,l)=>s+l.baseCents,0);
 if(!Number.isSafeInteger(pricedSubtotalCents)||!lines.length)return fail("Brak rozpoznanych jednoznacznych pozycji FULL.");
 const fullCents=full.directCost===null||excluded.length||pricedSubtotalCents!==cents(full.directCost)?null:pricedSubtotalCents;
 return {ok:true,revision,documentKey:key,laborRate:input.labor_rate,pricedSubtotalCents,fullCents,lines,excluded,reviewIssues:full.issues.map(i=>i.message)};
}
export type SensitivityRule={bucketId:string;priceLow:number;priceHigh:number;quantityLow:number;quantityHigh:number;basis:string};
export type SensitivityDraft={name:string;rules:SensitivityRule[]};
const pct=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max&&Math.abs(v*100-Math.round(v*100))<1e-7;
export function solveSensitivity(raw:unknown,basis:SensitivityBasis){
 if(!obj(raw)||!exact(raw,["name","rules"])||!str(raw.name,150)||!Array.isArray(raw.rules)||!raw.rules.length||raw.rules.length>SENSITIVITY_LIMIT)return fail("Uzupełnij nazwę scenariusza i co najmniej jedno założenie.");
 const byId=new Map(basis.lines.flatMap(l=>l.buckets.map(b=>[b.id,b] as const))),seen=new Set<string>(),byRow=new Map<string,{rule:SensitivityRule;bucket:SensitivityBucket;low:number;high:number}[]>();
 for(const v of raw.rules){
  if(!obj(v)||!exact(v,["bucketId","priceLow","priceHigh","quantityLow","quantityHigh","basis"])||typeof v.bucketId!=="string"||seen.has(v.bucketId)||!str(v.basis,300)||!pct(v.priceLow,-100,0)||!pct(v.priceHigh,0,500)||!pct(v.quantityLow,-100,0)||!pct(v.quantityHigh,0,500))return fail("Każdy składnik wymaga jednego jawnego przedziału procentowego i podstawy. Ryzyko niskie ≤ 0%, wysokie ≥ 0%.");
  const b=byId.get(v.bucketId);if(!b||(!b.quantityFactor&&(v.quantityLow!==0||v.quantityHigh!==0)))return fail("Składnik nieaktualny lub brak rozpisanego czasu/ilości.");
  seen.add(b.id);const r=v as SensitivityRule;
  if(r.priceLow===0&&r.priceHigh===0&&r.quantityLow===0&&r.quantityHigh===0)return fail("Wpisz co najmniej jedną różnicę procentową dla składnika.");
  const adjusted=(p:number,q:number)=>{if(p===0&&q===0)return b.amount;const a=b.raw*(1+p/100)*(1+q/100);return b.roundComponent?cents(a)/100:a;};
  const low=adjusted(r.priceLow,r.quantityLow),high=adjusted(r.priceHigh,r.quantityHigh);if(!safe(low)||!safe(high))return fail("Kwota scenariusza poza zakresem kalkulatora.");
  const parts=byRow.get(b.rowId)??[];parts.push({rule:r,bucket:b,low,high});byRow.set(b.rowId,parts);
 }
 let low=basis.pricedSubtotalCents,high=low,selectedBase=0;
 const changes=[];
 for(const line of basis.lines){
  const parts=byRow.get(line.id);if(!parts)continue;
  const sums=parts.reduce((s,p)=>({base:s.base+p.bucket.amount,low:s.low+p.low,high:s.high+p.high}),{base:0,low:0,high:0});
  const l=cents(Math.max(0,line.raw-sums.base+sums.low)),h=cents(line.raw-sums.base+sums.high);
  // A zero per-side change preserves the exact saved rounded extended line.
  const lo=sums.low===sums.base?line.baseCents:l,hi=sums.high===sums.base?line.baseCents:h;
  if(!Number.isSafeInteger(lo)||!Number.isSafeInteger(hi)||lo>line.baseCents||hi<line.baseCents)return fail("Nie udało się uzgodnić zaokrąglenia pozycji z bazą.");
  low+=lo-line.baseCents;high+=hi-line.baseCents;selectedBase+=line.baseCents;
  changes.push({lineId:line.id,label:line.label,reference:line.reference,documentRevision:line.documentRevision,base:line.baseCents,low:lo,high:hi,lowDelta:lo-line.baseCents,highDelta:hi-line.baseCents,parts});
 }
 if(![low,high,selectedBase].every(Number.isSafeInteger))return fail("Suma scenariusza poza zakresem.");
 return {ok:true as const,base:basis.pricedSubtotalCents,low,high,lowDelta:low-basis.pricedSubtotalCents,highDelta:high-basis.pricedSubtotalCents,selectedBase,changedRows:changes.length,changes,partial:basis.fullCents===null||basis.reviewIssues.length>0,excluded:basis.excluded,unadjustedRows:basis.lines.length-changes.length};
}
