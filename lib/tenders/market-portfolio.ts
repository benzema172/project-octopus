import {money} from "./market-comparison";
import {externalLink} from "./policy";
export const PORTFOLIO_EVENT_LIMIT=50;
export const MARKET_EVENT_KINDS=["hypothetical_price_frozen","market_opening_logged","market_award_logged"] as const;
type Kind=typeof MARKET_EVENT_KINDS[number];
export type PortfolioEvent={tender_id:string|null;kind:string;detail:unknown;created_at?:string|null};
export type PortfolioCase={id:string;title:string;buyer?:string|null;source_url?:string|null};
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const positive=(v:unknown)=>{const c=money(v);return c!==null&&c>0?c/100:null;};
const source=(x:unknown)=>typeof x==="string"?externalLink(x):null;
const date=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?v:null;
const percent=(a:number|null,b:number|null)=>a!==null&&b!==null&&b>0?Math.round((a-b)/b*10000)/100:null;
const median=(values:(number|null)[])=>{const x=values.filter((v):v is number=>v!==null).sort((a,b)=>a-b),n=x.length;return {n,value:n?Math.round((x[Math.floor((n-1)/2)]+x[Math.floor(n/2)])/2*100)/100:null};};
function opening(raw:unknown){
 const x=obj(raw),sourceUrl=source(x.sourceUrl),publishedAt=date(x.publishedAt);
 if(!sourceUrl||!publishedAt||!Array.isArray(x.offers)||x.offers.length>100)return null;
 const prices=x.offers.map(v=>positive(obj(v).gross));
 if(prices.some(p=>p===null))return null;
 const budgetGross=money(x.budgetGross);
 return {sourceUrl,publishedAt,budgetGross:budgetGross===null?null:budgetGross/100,prices:prices as number[]};
}
function award(raw:unknown){
 const x=obj(raw),sourceUrl=source(x.sourceUrl),publishedAt=date(x.publishedAt);
 if(!sourceUrl||!publishedAt)return null;
 if(x.outcome==="cancelled")return {sourceUrl,publishedAt,outcome:"cancelled" as const,gross:null,bidder:null};
 const gross=positive(x.gross),bidder=typeof x.bidder==="string"?x.bidder.trim():"";
 return x.outcome==="selected"&&gross!==null&&bidder&&bidder.length<=250?{sourceUrl,publishedAt,outcome:"selected" as const,gross,bidder}:null;
}
/** Input comes from a workspace-scoped event query, latest created_at/id first per kind. Only latest saved record per case/kind is used; invalid latest is unknown, not replaced with stale data. */
export function marketPortfolio(cases:readonly PortfolioCase[],events:readonly PortfolioEvent[],truncated:boolean){
 const allowed=new Map(cases.map(c=>[c.id,c])),latest=new Map<string,Partial<Record<Kind,unknown>>>();
 for(const event of events){if(!event.tender_id||!allowed.has(event.tender_id)||!(MARKET_EVENT_KINDS as readonly string[]).includes(event.kind))continue;
  const kind=event.kind as Kind,old=latest.get(event.tender_id)??{};
  if(!Object.prototype.hasOwnProperty.call(old,kind))old[kind]=event.detail;
  latest.set(event.tender_id,old);
 }
 const rows=[...latest].map(([id,e])=>{
  const c=allowed.get(id)!,b=obj(e.hypothetical_price_frozen),benchmark=b.not_submitted===true?positive(b.gross):null,o=opening(e.market_opening_logged),a=award(e.market_award_logged);
  const lowest=o?.prices.length?Math.min(...o.prices):null,budget=o?.budgetGross??null;
  const hypotheticalRank=benchmark!==null&&o?1+o.prices.filter(p=>p<benchmark).length:null,hypotheticalRankThrough=hypotheticalRank!==null&&o?hypotheticalRank+o.prices.filter(p=>p===benchmark).length:null;
  return {id,title:c.title,buyer:c.buyer??null,sourceUrl:source(c.source_url),benchmark,benchmarkRevision:benchmark!==null&&Number.isSafeInteger(b.estimateRevision)&&Number(b.estimateRevision)>0?Number(b.estimateRevision):null,
   opening:o?{sourceUrl:o.sourceUrl,publishedAt:o.publishedAt,offerCount:o.prices.length,budgetGross:budget,lowestGross:lowest}:null,award:a,hypotheticalRank,hypotheticalRankThrough,
   vsLowest:percent(benchmark,lowest),vsBudget:percent(benchmark,budget),vsAward:percent(benchmark,a?.outcome==="selected"?a.gross:null)};
 });
 return {truncated,eventLimit:PORTFOLIO_EVENT_LIMIT,rows,totals:{cases:rows.length,benchmarks:rows.filter(r=>r.benchmark!==null).length,openings:rows.filter(r=>r.opening!==null).length,selected:rows.filter(r=>r.award?.outcome==="selected").length,cancelled:rows.filter(r=>r.award?.outcome==="cancelled").length,unknownAward:rows.filter(r=>r.award===null).length,vsLowest:median(rows.map(r=>r.vsLowest)),vsBudget:median(rows.map(r=>r.vsBudget)),vsAward:median(rows.map(r=>r.vsAward))}};
}
export type MarketPortfolio=ReturnType<typeof marketPortfolio>;
