import type {EstimateRow,EstimateVariantResult,EstimateSource} from "./estimates";
export const TRADE_GROUPS=["construction","sanitary","electrical","road","unassigned"] as const;
export type TradeGroup=typeof TRADE_GROUPS[number];
export const SOURCE_GROUPS=["boq","design","added"] as const;
export const TRADE_LABELS:Record<TradeGroup,string>={construction:"Budowlana",sanitary:"Sanitarna / HVAC",electrical:"Elektryczna / teletechniczna",road:"Drogowa / nawierzchnie",unassigned:"Wspólne / do przypisania"};
export const SOURCE_LABELS:Record<EstimateSource,string>={boq:"Przedmiar",design:"Projekt",added:"Uzupełnienia"};
type TradeEvidence="explicit"|"suggested"|"unknown"|"conflict";
type Identifiable=Pick<EstimateRow,"label"|"reference"|"document_revision">;
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/gi,"l").toLowerCase();
const patterns:Record<Exclude<TradeGroup,"unassigned">,RegExp>={
 construction:/\b(?:murowan\w*|mur\w*|strop\w*|tynk\w*|malowan\w*|posadzk\w*|gres\w*|plytki podlogow\w*|dach\w*|zelbet\w*|fundament\w*|stolark\w*|drzwi\w*)\b/,
 sanitary:/\b(?:kanalizac\w*|wodociag\w*|instalac\w* sanitarn\w*|wentylac\w*|klimatyzac\w*|ciepl\w* wod\w*|hydrofor\w*|przepompown\w*|rurociag\w*)\b/,
 electrical:/\b(?:elektrycz\w*|rozdzielnic\w*|wlz|opraw\w* oswietleniow\w*|kab(?:el|l)\w*|uziemien\w*|swiatlowod\w*|akpia|teletechnicz\w*)\b/,
 road:/\b(?:kostk\w* brukow\w*|asfalt\w*|kraweznik\w*|chodnik\w*|jezdni\w*|podbudow\w* drogow\w*|nawierzchni\w* drogow\w*)\b/
};
const explicitPatterns:Record<Exclude<TradeGroup,"unassigned">,RegExp>={
 construction:/\bbranz\w*\s*[:–-]?\s*(?:budowlan\w*|konstrukcyjn\w*|architektoniczn\w*)\b/,
 sanitary:/\bbranz\w*\s*[:–-]?\s*(?:sanitarn\w*|hvac)\b/,
 electrical:/\bbranz\w*\s*[:–-]?\s*(?:elektrycz\w*|teletechnicz\w*)\b/,
 road:/\bbranz\w*\s*[:–-]?\s*drogow\w*\b/
};
const shared=/\b(?:transport\w*|wywoz\w*|urob\w*|utylizac\w*|wykop\w*|odwodnien\w* wykop\w*|wynaj\w*|robot\w* ziemn\w*)\b/;
const trades=TRADE_GROUPS.filter((k):k is Exclude<TradeGroup,"unassigned">=>k!=="unassigned");
/** No authoritative trade is invented. Explicit recorded labels and
 * unambiguous text suggestions are distinguished; common/ambiguous costs
 * remain one unassigned group rather than being apportioned or omitted. */
export function suggestEstimateTrade(row:Identifiable):{group:TradeGroup;evidence:TradeEvidence}{
 const label=fold(typeof row.label==="string"?row.label:"");
 const recorded=[label,fold(typeof row.reference==="string"?row.reference:""),fold(typeof row.document_revision==="string"?row.document_revision:"")];
 const explicit=trades.filter(k=>recorded.some(text=>explicitPatterns[k].test(text)));
 const cues=trades.filter(k=>patterns[k].test(label));
 if(explicit.length>1||cues.length>1||explicit.length===1&&cues.length===1&&explicit[0]!==cues[0])return {group:"unassigned",evidence:"conflict"};
 if(explicit.length===1)return {group:explicit[0],evidence:"explicit"};
 if(shared.test(label))return {group:"unassigned",evidence:"unknown"};
 return cues.length===1?{group:cues[0],evidence:"suggested"}:{group:"unassigned",evidence:"unknown"};
}
export type GroupTotal={priced:number;pending:number;cents:number;explicit:number;suggested:number;unknown:number;conflict:number};
const empty=():GroupTotal=>({priced:0,pending:0,cents:0,explicit:0,suggested:0,unknown:0,conflict:0});
export function groupedEstimateCosts(view:EstimateVariantResult,scopeRows:readonly EstimateRow[]){
 const bySource=Object.fromEntries(SOURCE_GROUPS.map(k=>[k,empty()])) as Record<EstimateSource,GroupTotal>;
 const byTrade=Object.fromEntries(TRADE_GROUPS.map(k=>[k,empty()])) as Record<TradeGroup,GroupTotal>;
 const scope=new Set(scopeRows.map(r=>r.id)),covered=new Set<string>();
 let valid=scope.size===scopeRows.length&&scopeRows.every(row=>row.applies_to.includes(view.variant)),subtotal=0,priced=0,pending=0;
 function add(row:EstimateRow,cents:number|null){
  if(covered.has(row.id)||!scope.has(row.id)||!row.applies_to.includes(view.variant)||!SOURCE_GROUPS.includes(row.source)||cents!==null&&(!Number.isSafeInteger(cents)||cents<0&&!row.historical_deduction)){valid=false;return;}
  covered.add(row.id);
  const base=row.historical_deduction?scopeRows.find(r=>r.id===row.historical_deduction?.baseRowId):undefined;
  if(row.historical_deduction&&!base){valid=false;return;}
  const classification=suggestEstimateTrade(base??row);
  const source=bySource[row.source],trade=byTrade[classification.group];
  for(const g of [source,trade]){
   if(cents===null)g.pending++;else {g.priced++;g.cents+=cents;}
  }
  trade[classification.evidence]++;
  if(cents===null)pending++;else{priced++;subtotal+=cents;if(!Number.isSafeInteger(subtotal))valid=false;}
 }
 for(const line of view.rows)add(line.row,Math.round(line.lineCost*100));
 for(const row of view.pendingRows)add(row,null);
 const expected=Math.round(view.pricedSubtotal*100);
 const reconciled=valid&&Number.isSafeInteger(expected)&&subtotal===expected;
 return {bySource,byTrade,reconciled,subtotalCents:subtotal,priced,pending,excluded:Math.max(0,scopeRows.length-covered.size),scopeCount:scopeRows.length,complete:reconciled&&view.directCost!==null&&covered.size===scopeRows.length&&pending===0};
}
