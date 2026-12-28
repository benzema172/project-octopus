import {calculateEstimates} from "./estimates";
import {estimateBreakdown} from "./estimate-review";
import {makeHypotheticalPrice,marketCostTarget,marketOpeningStats,money,type MarketOpening} from "./market-comparison";
import {deadlineTimestamp} from "./offer-review";
import {externalLink} from "./policy";
import {latestPublication,type ObservationRow} from "./market-chronology";

const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const instant=(x:unknown)=>typeof x==="string"?deadlineTimestamp(x):null;
const source=(x:unknown)=>typeof x==="string"?externalLink(x):null;
export type MarketLearningStatus="pre_result"|"retrospective"|"unknown"|"partial"|"no_benchmark"|"no_result";
export const marketLearningLabels:Record<MarketLearningStatus,string>={
 pre_result:"Wzorzec sprzed terminu i wyników",retrospective:"Porównanie po terminie lub wyniku – tylko retrospekcja",unknown:"Chronologia lub koszt niepotwierdzone",partial:"Niepełna historia – poza próbą uczącą",no_benchmark:"Brak zamrożonego wzorca",no_result:"Brak informacji z otwarcia lub rozstrzygnięcia"
};
/** Never use a later benchmark as an independent prediction. Publication time,
 * recording time and the deadline captured in the immutable benchmark all
 * matter. Old unverified or partial histories are descriptive only. */
export function marketResultLearning(benchmark:ObservationRow|null|undefined,openings:readonly ObservationRow[],awards:readonly ObservationRow[],truncated:boolean){
 const b=obj(benchmark?.detail);
 const frozenAt=instant(benchmark?.created_at),deadline=instant(b.offer_deadline);
 const validPrice= b.not_submitted===true&&typeof b.estimateRevision==="number"&&Number.isSafeInteger(b.estimateRevision)&&b.estimateRevision>0?
  makeHypotheticalPrice({directCost:b.directCost,overhead:b.overhead,profit:b.profit,vatRate:b.vatRate,source:b.source,estimateRevision:b.estimateRevision}):null;
 const price=validPrice&&money(validPrice.gross)===money(b.gross)&&money(validPrice.net)===money(b.net)?validPrice:null;
 const results=[...openings,...awards];
 const observations=results.map(r=>{
  const d=obj(r.detail),at=instant(d.publishedAt),recorded=instant(r.created_at);
  return at!==null&&recorded!==null&&at<=recorded&&source(d.sourceUrl)?at:null;
 });
 const times=observations.filter((x):x is number=>x!==null),first=times.length?Math.min(...times):null;
 const selected=latestPublication(openings),d=obj(selected?.detail);
 const openingValid=source(d.sourceUrl)&&instant(d.publishedAt)!==null&&Array.isArray(d.offers)&&d.offers.length<=100&&d.offers.every(v=>money(obj(v).gross)!==null&&Number(obj(v).gross)>0);
 const stats=openingValid?marketOpeningStats({offers:d.offers as MarketOpening["offers"],budgetGross:d.budgetGross as number|null,sourceUrl:d.sourceUrl as string,publishedAt:d.publishedAt as string}):null;
 const selectedAward= obj(latestPublication(awards)?.detail);
 // A later cancellation is a real outcome, never an awarded contract.
 const cancelled=selectedAward.outcome==="cancelled"&&source(selectedAward.sourceUrl)!==null&&instant(selectedAward.publishedAt)!==null;
 let status:MarketLearningStatus;
 if(b.not_submitted!==true||money(b.gross)===null||Number(b.gross)<=0)status="no_benchmark";
 else if(!results.length)status="no_result";
 else if(frozenAt!==null&&(first!==null&&frozenAt>=first||deadline!==null&&frozenAt>=deadline))status="retrospective";
 else if(truncated)status="partial";
 else if(!price||frozenAt===null||deadline===null||first===null||observations.some(x=>x===null)||!stats)status="unknown";
 else if(first<deadline)status="unknown";
 else status="pre_result";
 // A price-only distribution is not an observed unit-cost ratio. The
 // mathematical threshold is always anchored to the frozen FULL cost and
 // the saved markup, profit and tax, never to an alleged competitor cost.
 const medianTarget=price&&stats?marketCostTarget(price,stats.median,price.profit):null;
 const minimumTarget=price&&stats?marketCostTarget(price,stats.lowest,price.profit):null;
 const budgetTarget=price&&openingValid&&typeof d.budgetGross==="number"&&d.budgetGross>0?marketCostTarget(price,d.budgetGross,price.profit):null;
 const review=stats&&money(b.gross)!==null&&b.not_submitted===true?
  Number(b.gross)>stats.median?"above_median" as const:Number(b.gross)>=stats.lowest?"within_market" as const:"below_minimum" as const:null;
 return {status,frozenAt:frozenAt===null?null:new Date(frozenAt).toISOString(),deadline:deadline===null?null:new Date(deadline).toISOString(),firstPublication:first===null?null:new Date(first).toISOString(),
  distribution:stats,medianTarget,minimumTarget,budgetTarget,review,cancelled,
  /** A validated paired opening only; cancelled is a valid opening but not a winning price. */
  eligible:status==="pre_result"};
}
export type MarketResultLearning=ReturnType<typeof marketResultLearning>;

/** Only the exact immutable saved FULL snapshot can substantiate its cost
 * mix. A current or partial revision is not a substitute. */
export function verifiedLearningCostBasis(benchmark:unknown,snapshotRow:unknown){
 const b=obj(benchmark),r=obj(snapshotRow),snapshot=obj(r.snapshot);
 if(b.not_submitted!==true||!Number.isSafeInteger(b.estimateRevision)||Number(b.estimateRevision)<1||r.revision!==b.estimateRevision||!Array.isArray(snapshot.rows)||snapshot.rows.length>2000||typeof snapshot.labor_rate!=="number")return null;
 const result=calculateEstimates(snapshot),full=result.variants.full;
 if(full.directCost===null||money(full.directCost)===null||money(full.directCost)!==money(b.directCost))return null;
 const cost=estimateBreakdown(result,"full",snapshot.labor_rate);
 return {revision:Number(r.revision),directCost:full.directCost,status:full.status,rows:full.rows.length,cost};
}
export type LearningCostBasis=NonNullable<ReturnType<typeof verifiedLearningCostBasis>>;
