import {classifyTenderIndustries} from "./industries";
import {canTransitionTender,tenderStatuses,type TenderStatus} from "./policy";
import {selectedAwardEvidence,type ResultWatchCase,type ResultWatchEvent} from "./result-watch";
export const DECISION_HISTORY_LIMIT=200,AWARD_HISTORY_LIMIT=150,LEARNING_EXAMPLE_LIMIT=15;
export type DecisionRecord={id:string;tender_id:string;created_at:string;from_status:string;to_status:string};
export type LearningCase=ResultWatchCase;
export type LearningExample={key:string;id:string;title:string;kind:"accepted"|"rejected"|"award";at:string;sourceUrl?:string;stage:string};
const phase=(x:string):x is TenderStatus=>(tenderStatuses as readonly string[]).includes(x);
const positive=(x:string)=>["formal","detailed","priced","submitted"].includes(x);
const validTime=(x:string,now:Date)=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&Date.parse(x)<=now.valueOf();
/** The API has already limited decisions to the logged-in actor, and joined
 * cases/events to the authorized workspace. Current status must corroborate
 * the latest actual transition. Never infer a decision from a status alone. */
export function learningExamples(cases:LearningCase[],decisions:DecisionRecord[],awards:ResultWatchEvent[],now:Date){
 const caseMap=new Map(cases.map(c=>[c.id,c])),seen=new Set<string>(),examples:LearningExample[]=[];
 const decisionTruncated=decisions.length>DECISION_HISTORY_LIMIT,awardTruncated=awards.length>AWARD_HISTORY_LIMIT;
 const sorted=decisions.slice(0,DECISION_HISTORY_LIMIT).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id));
 let ignored=0;
 for(const d of sorted){
  const c=caseMap.get(d.tender_id);if(!c||seen.has(c.id)||d.from_status===d.to_status)continue;
  // Ambiguous same-instant events are not trustworthy training examples.
  seen.add(c.id);
  if((decisionTruncated&&Date.parse(d.created_at)===Date.parse(decisions[DECISION_HISTORY_LIMIT].created_at))||!validTime(d.created_at,now)||!phase(d.from_status)||!phase(d.to_status)||!canTransitionTender(d.from_status,d.to_status)||sorted.some(x=>x.tender_id===d.tender_id&&x.id!==d.id&&x.from_status!==x.to_status&&Date.parse(x.created_at)===Date.parse(d.created_at)&&x.to_status!==d.to_status)){ignored++;continue;}
  const kind=positive(d.to_status)&&positive(c.status)?"accepted":d.to_status==="rejected"&&c.status==="rejected"?"rejected":null;
  if(kind)examples.push({key:kind+":"+c.id,id:c.id,title:c.title,kind,at:d.created_at,stage:c.status});
  else ignored++;
 }
 // If only a subset of market events is available, a newer declared
 // publication could be outside the sample. Do not select award examples.
 if(!awardTruncated){
  const groups=new Map<string,ResultWatchEvent[]>();
  for(const a of awards){if(a.kind!=="market_award_logged"||!caseMap.has(a.tender_id))continue;const group=groups.get(a.tender_id)??[];group.push(a);groups.set(a.tender_id,group);}
  for(const [id,rows] of groups){const c=caseMap.get(id)!;const e=selectedAwardEvidence(c,rows,now);if(e)examples.push({key:"award:"+id,id,title:c.title,kind:"award",at:e.publishedAt,sourceUrl:e.sourceUrl,stage:c.status});else ignored++;}
 }
 const ordered=examples.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||a.key.localeCompare(b.key));
 const totals={accepted:ordered.filter(r=>r.kind==="accepted").length,rejected:ordered.filter(r=>r.kind==="rejected").length,award:ordered.filter(r=>r.kind==="award").length};
 const sample=ordered.filter((r,i)=>ordered.slice(0,i).filter(x=>x.kind===r.kind).length<LEARNING_EXAMPLE_LIMIT);
 return {examples:sample,totals,decisionEvents:Math.min(decisions.length,DECISION_HISTORY_LIMIT),awardEvents:Math.min(awards.length,AWARD_HISTORY_LIMIT),decisionTruncated,awardTruncated,ignored,asOf:now.toISOString()};
}
export type LearningHistory=ReturnType<typeof learningExamples>;
const boilerplate=new Set(["robot","roboty","budowa","budowy","remont","modernizacja","przebudowa","wykonanie","wykonania","zadanie","zadania","postepowanie","zamowienie","zamowienia","publicznego","zakresie","ramach","terenie","dotyczace","czesc","etap","gmina","miasto","dostawa","montaz","instalacja","instalacji"]);
function tokens(title:string){
 const normalized=title.toLowerCase().replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"").replace(/[^a-z0-9]+/g," ");
 return new Set(normalized.split(" ").filter(t=>t.length>=5&&/[a-z]/.test(t)&&!boilerplate.has(t)).map(t=>t.slice(0,5)));
}
type Features={tokens:Set<string>;industries:ReturnType<typeof classifyTenderIndustries>};
const features=(title:string):Features=>({tokens:tokens(title),industries:classifyTenderIndustries({title})});
function compare(a:Features,b:Features){
 const overlap=[...a.tokens].filter(t=>b.tokens.has(t)).length;
 if(!overlap)return 0;
 const jaccard=overlap/(a.tokens.size+b.tokens.size-overlap);
 const sharedIndustry=a.industries.some(v=>b.industries.includes(v));
 return Math.round((.8*jaccard+(sharedIndustry ? .2 : 0))*100);
}
export type LearningCandidate={id:string;title:string};
export type LearningMatch={example:LearningExample;similarity:number};
export function rankFromDecisions(candidates:LearningCandidate[],examples:LearningExample[]){
 const learned=examples.slice(0,LEARNING_EXAMPLE_LIMIT*3).map(example=>({example,features:features(example.title)}));
 return candidates.slice(0,300).map(c=>{
  const f=features(c.title),matches=learned.filter(e=>e.example.id!==c.id).map(e=>({example:e.example,similarity:compare(f,e.features)})).filter(e=>e.similarity>=15).sort((a,b)=>b.similarity-a.similarity||a.example.key.localeCompare(b.example.key));
  const top=(kind:LearningExample["kind"])=>matches.find(e=>e.example.kind===kind)??null;
  const accepted=top("accepted"),rejected=top("rejected"),award=top("award");
  // Awards are market patterns, not wins attributable to this company.
  // Never double-weight the same case as both own acceptance and market example.
  const awardWeight=award&&(award.example.id===accepted?.example.id||award.example.id===rejected?.example.id)?0:award?.similarity??0;
  const score=Math.round(.75*(accepted?.similarity??0)-.75*(rejected?.similarity??0)+.25*awardWeight);
  return {...c,score,accepted,rejected,award:awardWeight?award:null,matched:!!(accepted||rejected||awardWeight)};
 }).sort((a,b)=>b.score-a.score||Number(b.matched)-Number(a.matched)||a.id.localeCompare(b.id));
}
