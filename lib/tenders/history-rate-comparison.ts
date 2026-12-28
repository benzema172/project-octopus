import type {RatePreview} from "./rate-preview";
import type {ArchivedRateMatch} from "./rate-archive";
type Match=RatePreview|ArchivedRateMatch;
const valid=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1e12;
const money=(n:number)=>Math.round(n*100)/100;
export type HistoricalComparison={historical:number;adjusted:number|null;wageDelta:number|null;currentDelta:number|null;completeBasis:boolean;exact:boolean;ageDays:number|null;historicalHours:number};
/** Revalues only the documented ordinary historical labour hours. Never
 * inflates materials/other rates or treats archived M+R as a full current cost. */
export function compareHistoricalRate(match:Match,currentLaborRate:unknown,currentUnitCost:unknown,now=new Date()):HistoricalComparison|null{
 if(!valid(match.direct)||match.direct<=0||!valid(match.labor_hours)||!valid(match.previousLaborRate))return null;
 const exact=match.similarity.kind==="exact",archive=match.origin==="archive"&&"priceBasis" in match;
 const completeBasis=!archive||match.priceBasis==="direct_components";
 const parsed=Date.parse(match.savedAt),ageDays=Number.isFinite(parsed)&&Number.isFinite(now.valueOf())&&parsed<=now.valueOf()?Math.floor((now.valueOf()-parsed)/86400000):null;
 if(!valid(currentLaborRate))return {historical:match.direct,adjusted:null,wageDelta:null,currentDelta:null,completeBasis,exact,ageDays,historicalHours:match.labor_hours};
 const rawDelta=match.labor_hours*(currentLaborRate-match.previousLaborRate),adjusted=match.direct+rawDelta;
 if(!Number.isFinite(adjusted)||adjusted<0||adjusted>1e12)return {historical:match.direct,adjusted:null,wageDelta:null,currentDelta:null,completeBasis,exact,ageDays,historicalHours:match.labor_hours};
 // Delta to current FULL only where the matching description is exact and
 // historical amount explicitly includes direct components. Still not proof.
 const currentDelta=exact&&completeBasis&&valid(currentUnitCost)&&currentUnitCost>0?money(currentUnitCost-adjusted):null;
 return {historical:match.direct,adjusted:money(adjusted),wageDelta:money(rawDelta),currentDelta,completeBasis,exact,ageDays,historicalHours:match.labor_hours};
}
