import type {ChangeRow} from "../../lib/tenders/change-feed";
const formatDay=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"});
export const notificationDay=(at:string)=>Number.isFinite(Date.parse(at))?formatDay.format(new Date(at)):null;
export type ChangeGroup={id:string;caseId:string;title:string;category:ChangeRow["category"];day:string|null;rows:ChangeRow[];repeatCount:number;reviewCount:number};
// Related informational entries are folded for display only. Deadline changes,
// answers and recording of market results always retain their own visible entry.
export function groupChangeRows(rows:readonly ChangeRow[]):ChangeGroup[]{
 const groups=new Map<string,ChangeGroup>();
 for(const row of rows){const day=notificationDay(row.recordedAt),critical=row.category==="market"||row.category==="clarification"||!!row.before||!!row.after||row.sameRevisionDifferentEntries===true;
  const key=critical||!day?JSON.stringify(["entry",row.id]):JSON.stringify(["group",row.caseId,row.category,day]);
  const g=groups.get(key)??{id:key,caseId:row.caseId,title:row.title,category:row.category,day,rows:[],repeatCount:0,reviewCount:0};g.rows.push(row);g.repeatCount+=row.repeatedRecords?.length??0;if(row.action==="review")g.reviewCount++;groups.set(key,g);
 }return [...groups.values()];
}
export type MentionGroup<T>={id:string;tenderId:string;title:string;day:string|null;items:T[];unread:number};
export function groupMentions<T extends {id:string;tenderId:string;tenderTitle?:string;at:string;acknowledged:boolean;kind?:string}>(items:readonly T[]):MentionGroup<T>[] {
 const groups=new Map<string,MentionGroup<T>>();for(const item of items){const day=notificationDay(item.at),key=day&&item.kind!=="decision"?JSON.stringify([item.tenderId,day]):JSON.stringify([item.tenderId,item.id]);const g=groups.get(key)??{id:key,tenderId:item.tenderId,title:item.tenderTitle??"Sprawa",day,items:[],unread:0};g.items.push(item);if(!item.acknowledged)g.unread++;groups.set(key,g);}return [...groups.values()];
}
