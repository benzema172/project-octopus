/** Immutable, private price benchmark. It is not a submitted offer or full scoring. */
export type HypotheticalPrice = {
  net: number; gross: number; directCost: number; overhead: number; profit: number;
  vatRate: number; source: string; estimateRevision: number | null;
};
export type MarketOffer = { bidder: string; gross: number };
export type MarketObservationTimes={firstSeenAt?:string;notificationAt?:string|null;revision?:string};
export type MarketPdfEvidence={reference:string;procedureUrl:string;sha256:string;reviewed:true};
export type MarketOpening = MarketObservationTimes & { pdfEvidence?:MarketPdfEvidence; sourceUrl: string; publishedAt: string; budgetGross: number | null; offers: MarketOffer[] };
export type MarketAward = MarketObservationTimes & { sourceUrl: string; publishedAt: string; outcome: "selected" | "cancelled"; bidder?: string; gross?: number; note?: string };
const MAX_PLN = 100_000_000_000;
export function money(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_PLN) return null;
  const cents = Math.round(value * 100);
  return Math.abs(value * 100 - cents) <= Math.max(1e-7, Number.EPSILON * value * 100 * 4) ? cents : null;
}
const roundRate = (base: number, percent: number) => Math.round(base * percent / 100 + 1e-7);
function rate(value:unknown,maximum:number): value is number {
  return typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=maximum&&Math.abs(value*100-Math.round(value*100))<1e-7;
}
export function makeHypotheticalPrice(input: { directCost:unknown; overhead:unknown; profit:unknown; vatRate:unknown; source:unknown; estimateRevision?:number|null }):HypotheticalPrice|null {
  const cost=money(input.directCost);
  if(cost===null||cost===0||!rate(input.overhead,100)||!rate(input.profit,100)||!rate(input.vatRate,100)||typeof input.source!=="string"||!input.source.trim()||input.source.trim().length>500)return null;
  const estimateRevision=input.estimateRevision??null;
  if(estimateRevision!==null&&(!Number.isSafeInteger(estimateRevision)||estimateRevision<1))return null;
  const overheadAmount=roundRate(cost,input.overhead),profitAmount=roundRate(cost+overheadAmount,input.profit);
  const net=cost+overheadAmount+profitAmount,gross=net+roundRate(net,input.vatRate);
  if(net>MAX_PLN*100||gross>MAX_PLN*100)return null;
  return {directCost:cost/100,overhead:input.overhead,profit:input.profit,vatRate:input.vatRate,net:net/100,gross:gross/100,source:input.source.trim(),estimateRevision};
}
export function compareMarketPrice(benchmark:HypotheticalPrice,opening?:MarketOpening|null,award?:MarketAward|null) {
  const ours=money(benchmark.gross);
  if(ours===null||ours===0)throw new Error("Nieprawidłowa hipotetyczna cena.");
  const comparison=(amount:number|null|undefined)=>{
    const other=money(amount);
    if(other===null)return null;
    return {gross:other/100,delta:(ours-other)/100,deltaPercent:other===0?null:Math.round((ours-other)/other*10000)/100};
  };
  const offers=(opening?.offers??[]).map(offer=>({bidder:offer.bidder,amount:money(offer.gross)}));
  if(offers.some(item=>item.amount===null||item.amount<=0))throw new Error("Nieprawidłowa cena w informacji z otwarcia.");
  const sorted=offers.sort((a,b)=>a.amount!-b.amount!);
  // Competition ranking with ties; a hypothetical amount is not actually submitted.
  const cheaper=sorted.filter(item=>item.amount!<ours).length;
  const tied=sorted.filter(item=>item.amount===ours).length;
  return {
    submittedOffersCount:opening?sorted.length:null,
    hypotheticalRank:opening?cheaper+1:null,
    hypotheticalRankThrough:opening?cheaper+tied+1:null,
    lowest:sorted.length?comparison(sorted[0].amount!/100):null,
    budget:comparison(opening?.budgetGross),
    offers:sorted.map(item=>({bidder:item.bidder,...comparison(item.amount!/100)!})),
    award:award?.outcome==="selected"?{bidder:award.bidder??"",...comparison(award.gross)!}:null,
    cancelled:award?.outcome==="cancelled",
  };
}

/** Retrospective cost target only; the maximum direct cost is solved in grosz
 * using the same two-stage rounding as the original immutable benchmark. */
export function marketCostTarget(benchmark:HypotheticalPrice,targetGross:number,profit:number) {
  const target=money(targetGross),cost=money(benchmark.directCost);
  if(target===null||target<=0||cost===null||cost<=0||!rate(profit,100)||!rate(benchmark.overhead,100)||!rate(benchmark.vatRate,100))return null;
  let lo=0,hi=target;
  while(lo<hi){
    const mid=Math.floor((lo+hi+1)/2);
    const price=makeHypotheticalPrice({directCost:mid/100,overhead:benchmark.overhead,profit,vatRate:benchmark.vatRate,source:"Symulacja"});
    if(price&&money(price.gross)!<=target)lo=mid;else hi=mid-1;
  }
  const needed=Math.max(0,cost-lo);
  return {targetGross:target/100,profit,maximumDirectCost:lo/100,requiredSaving:needed/100,requiredSavingPercent:Math.round(needed/cost*10000)/100,headroom:Math.max(0,lo-cost)/100};
}
export function marketOpeningStats(opening:MarketOpening){
  const prices=opening.offers.map(offer=>money(offer.gross));
  if(prices.some(n=>n===null||n<=0))return null;
  const sorted=(prices as number[]).sort((a,b)=>a-b),n=sorted.length;
  if(!n)return null;
  const median=n%2?sorted[Math.floor(n/2)]:Math.round((sorted[n/2-1]+sorted[n/2])/2);
  const budget=money(opening.budgetGross);
  return {count:n,lowest:sorted[0]/100,second:n>=2?sorted[1]/100:null,median:median/100,highest:sorted[n-1]/100,aboveBudget:budget===null?null:sorted.filter(p=>p>budget).length};
}
