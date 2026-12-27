import {deadlineTimestamp} from "./offer-review";
import {latestDocumentPairs} from "./document-diff";
import {externalLink} from "./policy";
type ChangeEvent={id:string;kind:string;created_at?:string|null;detail?:{title?:string;source_url?:string;old_deadline?:string|null;new_deadline?:string|null;event_id?:string}|null};
type ChangeState="changed"|"same"|"unknown";
export type SourceChangeSignal={id:string;recordedAt:string|null;title:string;source:string|null;before:string|null;after:string|null;state:ChangeState;latestRecorded:boolean;card:"matches"|"differs"|"unknown"};
export function importantSourceChanges(events:readonly ChangeEvent[],cardDeadline?:string|null){
 const seen=new Set<string>(),rows:SourceChangeSignal[]=[];
 const card=deadlineTimestamp(cardDeadline);
 for(const e of events){if(e.kind!=="source_change"||seen.has(e.id))continue;seen.add(e.id);
  const a=typeof e.detail?.old_deadline==="string"?e.detail.old_deadline:null,b=typeof e.detail?.new_deadline==="string"?e.detail.new_deadline:null,old=deadlineTimestamp(a),next=deadlineTimestamp(b);
  const at=deadlineTimestamp(e.created_at);
  rows.push({id:e.id,recordedAt:at===null?null:new Date(at).toISOString(),title:typeof e.detail?.title==="string"&&e.detail.title.trim()?e.detail.title.trim().slice(0,250):"Zmiana w ogłoszeniu",source:typeof e.detail?.source_url==="string"?externalLink(e.detail.source_url):null,before:a,after:b,state:old===null||next===null?"unknown":old===next?"same":"changed",latestRecorded:false,card:card===null||next===null?"unknown":card===next?"matches":"differs"});
 }
 const chronological=[...rows].sort((a,b)=>(b.recordedAt??"").localeCompare(a.recordedAt??"")||a.id.localeCompare(b.id));
 // No single "latest" if records lack timestamps or are tied at the latest timestamp.
 if(chronological.length&&chronological.every(r=>r.recordedAt!==null)&&chronological[0].recordedAt!==chronological[1]?.recordedAt)chronological[0].latestRecorded=true;
 const priority=(r:SourceChangeSignal)=>r.latestRecorded&&r.state==="changed"?0:r.latestRecorded?1:r.state==="changed"?2:r.state==="unknown"?3:4;
 return chronological.sort((a,b)=>priority(a)-priority(b)||(b.recordedAt??"").localeCompare(a.recordedAt??"")||a.id.localeCompare(b.id));
}
export function pendingClarificationCount(events:readonly ChangeEvent[],authoritative?:readonly ChangeEvent[]){
 if(authoritative!==undefined)return {count:new Set(authoritative.map(e=>e.id)).size,authoritative:true};
 const resolved=new Set(events.filter(e=>e.kind==="clarification_resolved").map(e=>e.detail?.event_id));
 return {count:new Set(events.filter(e=>e.kind==="clarification_logged"&&!resolved.has(e.id)).map(e=>e.id)).size,authoritative:false};
}
type Revision=Parameters<typeof latestDocumentPairs>[0][number];
export function documentChangeSignals(documents:readonly Revision[]){
 return new Map(latestDocumentPairs(documents).map(({prior,current})=>[current.id,{priorVersion:prior.version,currentVersion:current.version,state:!prior.content_excerpt?.trim()||!current.content_excerpt?.trim()?"unknown":prior.content_excerpt===current.content_excerpt?"same":"changed"}] as const));
}
