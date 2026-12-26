import {organizationNip,organizationRegon,organizationRegistry} from "./organization-register";
import {competitorProfile,type CompetitorInput} from "./competitor-profile";
import {selectedAwardEvidence,type ResultWatchCase} from "./result-watch";
import {observationPublication} from "./market-chronology";

export const COMPETITOR_WATCH_KIND="private_competitor_watch_changed";
export const WATCH_LIMIT=8,WATCH_EVENT_LIMIT=500,WATCH_CASE_LIMIT=32;
type Registry=ReturnType<typeof organizationRegistry>;
type Group=Registry["groups"][number];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isId=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const stamp=(x:unknown):x is string=>typeof x==="string"&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
export function watchKey(x:unknown):x is string{
 if(typeof x!=="string"||x.length>100)return false;
 try{const a=JSON.parse(x);if(!Array.isArray(a)||JSON.stringify(a)!==x)return false;
 if(a[0]==="local")return a.length===2&&typeof a[1]==="string"&&a[1].length===14&&organizationRegon(a[1])===a[1];
 return a.length===3&&a[0]==="legal"&&(a[1]!==null||a[2]!==null)&&(a[1]===null||typeof a[1]==="string"&&organizationNip(a[1])===a[1])&&(a[2]===null||typeof a[2]==="string"&&a[2].length===9&&organizationRegon(a[2])===a[2]);}catch{return false;}
}
type Watch={key:string;since:string};
type Ack={key:string;caseId:string;eventId:string;publishedAt:string};
type Action={revision:number;action:"follow"|"unfollow";key:string;at:string}|({revision:number;action:"ack";at:string}&Ack);
export type WatchState={revision:number;watches:Watch[];acknowledged:Ack[]};
const chronological=(a:string,b:string)=>Date.parse(a)>=Date.parse(b);
export function readWatchHistory(rows:readonly {detail:unknown}[]):WatchState|null{
 if(rows.length>WATCH_EVENT_LIMIT)return null;
 const parsed:Action[]=[];
 for(const {detail:d} of rows){
  if(!obj(d)||!Number.isSafeInteger(d.revision)||Number(d.revision)<1||!watchKey(d.key)||!stamp(d.at))return null;
  if((d.action==="follow"||d.action==="unfollow")&&exact(d,["revision","action","key","at"]))parsed.push(d as Action);
  else if(d.action==="ack"&&exact(d,["revision","action","key","at","caseId","eventId","publishedAt"])&&isId(d.caseId)&&isId(d.eventId)&&stamp(d.publishedAt))parsed.push(d as Action);
  else return null;
 }
 parsed.sort((a,b)=>a.revision-b.revision);
 const active=new Map<string,Watch>(),acks:Ack[]=[],seen=new Set<string>();let last:string|null=null;
 for(const [i,e] of parsed.entries()){
  if(e.revision!==i+1||(last!==null&&!chronological(e.at,last)))return null;last=e.at;
  if(e.action==="follow"){
   if(active.has(e.key)||active.size>=WATCH_LIMIT)return null;active.set(e.key,{key:e.key,since:e.at});
  }else if(e.action==="unfollow"){if(!active.delete(e.key))return null;}
  else if(e.action==="ack"){
   const w=active.get(e.key),k=JSON.stringify([e.key,e.caseId]);
   if(!w||seen.has(k)||Date.parse(e.publishedAt)<=Date.parse(w.since)||!chronological(e.at,e.publishedAt))return null;
   seen.add(k);acks.push({key:e.key,caseId:e.caseId,eventId:e.eventId,publishedAt:e.publishedAt});
  }
 }
 return {revision:parsed.length,watches:[...active.values()],acknowledged:acks};
}
export function eligibleWatchGroups(reg:Registry){
 return reg.groups.filter(g=>!g.conflict&&watchKey(g.key)&&g.members.some(m=>m.link.candidate.role!=="buyer")).map(g=>({key:g.key,names:g.names,nip:g.nip,regon:g.regon}));
}
export function watchCandidateCases(reg:Registry,state:WatchState){
 const known=new Map(eligibleWatchGroups(reg).map(g=>[g.key,g])),inactive=state.watches.filter(w=>!known.has(w.key)).map(w=>w.key);
 if(reg.partial)return {ids:[],total:0,partial:true,inactive};
 const byCase=new Map<string,number>(),seen=new Set(state.acknowledged.map(a=>JSON.stringify([a.key,a.caseId])));
 for(const w of state.watches){
  if(!known.has(w.key))continue;
  const g=reg.groups.find(x=>x.key===w.key)!;
  for(const m of g.members){const c=m.link.candidate,p=Date.parse(c.publishedAt??"");
   if(c.role!=="award"||!Number.isFinite(p)||p<=Date.parse(w.since)||seen.has(JSON.stringify([w.key,m.caseId])))continue;
   byCase.set(m.caseId,Math.max(byCase.get(m.caseId)??0,p));
  }
 }
 const ids=[...byCase].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(x=>x[0]);
 return {ids:ids.slice(0,WATCH_CASE_LIMIT),total:ids.length,partial:ids.length>WATCH_CASE_LIMIT,inactive};
}
export type CompetitorAlert={key:string;caseId:string;eventId:string;publishedAt:string;sourceUrl:string;gross:number;company:string;title:string;places:{label:string;distance:number}[]};
function exactWin(reg:Registry,g:Group,record:CompetitorInput,asOf:string){
 // A later/revised/cancelled publication is not a second win. Multiple
 // distinct award events need human review rather than a new notification.
 if(record.awards.length!==1)return null;
 const c=record.case,award=record.awards[0],source=selectedAwardEvidence(c as ResultWatchCase,[{...award,tender_id:c.id,kind:"market_award_logged",created_at:award.created_at??asOf}],new Date(asOf));
 if(!source)return null;
 const currentGroup={...g,members:g.members.filter(m=>m.caseId===c.id)};
 const profile=competitorProfile({...reg,groups:reg.groups.map(x=>x.key===g.key?currentGroup:x)},g.key,[record],asOf),r=profile?.rows[0];
 if(!r||r.outcome!=="win"||!r.award?.own||r.award.eventId!==award.id||Date.parse(r.award.publishedAt)!==Date.parse(source.publishedAt)||r.award.url!==source.sourceUrl||!["inside","all_inside"].includes(r.geo.range))return null;
 return {key:g.key,caseId:c.id,eventId:award.id,publishedAt:r.award.publishedAt,sourceUrl:r.award.url,gross:r.award.gross,company:g.names[0],title:c.title,places:r.geo.places};
}
export function buildCompetitorAlerts(reg:Registry,state:WatchState,records:CompetitorInput[],asOf:string){
 const plan=watchCandidateCases(reg,state),alerts:CompetitorAlert[]=[],review:string[]=[];let checked=0;
 for(const id of plan.ids){
  const rs=records.filter(x=>x.case.id===id);if(rs.length!==1){review.push(id);continue;}checked++;
  const record=rs[0];let found=false;
  for(const w of state.watches){
   const g=reg.groups.find(x=>x.key===w.key&&!x.conflict);if(!g||state.acknowledged.some(a=>a.key===w.key&&a.caseId===id))continue;
   const candidate=g.members.some(m=>m.caseId===id&&m.link.candidate.role==="award"&&Date.parse(m.link.candidate.publishedAt??"")>Date.parse(w.since));
   if(!candidate)continue;
   const win=exactWin(reg,g,record,asOf);
   if(win&&Date.parse(win.publishedAt)>Date.parse(w.since)&&observationPublication(record.awards[0].detail)){alerts.push(win);found=true;}
  }
  if(!found)review.push(id);
 }
 return {alerts:alerts.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.caseId.localeCompare(b.caseId)),checked,total:plan.total,partial:plan.partial||checked!==plan.ids.length,reviewCount:review.length,inactive:plan.inactive,asOf};
}
export function nextWatchAction(state:WatchState,reg:Registry,raw:unknown,alerts:CompetitorAlert[],at:string):Action|null{
 if(!obj(raw)||!watchKey(raw.key)||!stamp(at))return null;
 const active=state.watches.some(w=>w.key===raw.key),revision=state.revision+1;
 // Reserve sufficient audit slots to deactivate every existing watch.
 if(raw.action==="follow"&&exact(raw,["action","key"])&&!active&&!reg.partial&&state.watches.length<WATCH_LIMIT&&revision+state.watches.length+1<=WATCH_EVENT_LIMIT&&eligibleWatchGroups(reg).some(g=>g.key===raw.key))return {revision,action:"follow",key:raw.key,at};
 if(raw.action==="unfollow"&&exact(raw,["action","key"])&&active&&revision<=WATCH_EVENT_LIMIT)return {revision,action:"unfollow",key:raw.key,at};
 if(raw.action==="ack"&&exact(raw,["action","key","caseId","eventId","publishedAt"])&&active&&revision+state.watches.length<=WATCH_EVENT_LIMIT&&!state.acknowledged.some(a=>a.key===raw.key&&a.caseId===raw.caseId)){
  const a=alerts.find(a=>a.key===raw.key&&a.caseId===raw.caseId&&a.eventId===raw.eventId&&a.publishedAt===raw.publishedAt);
  if(a)return {revision,action:"ack",key:a.key,caseId:a.caseId,eventId:a.eventId,publishedAt:a.publishedAt,at};
 }
 return null;
}
