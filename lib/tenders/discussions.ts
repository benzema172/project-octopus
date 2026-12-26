import {knownDate,validAssignee} from "./preparation-tasks";
export const DISCUSSION_PAGE=50;
export type Visibility="team"|"private";
export type DiscussionInput={id:string;visibility:Visibility;kind:"comment"|"decision";parentId:string|null;body:string;mentions:string[]};
export type Discussion={id:string;tenderId:string;authorId:string;parentId:string|null;kind:"comment"|"decision";body:string;mentions:string[];at:string;mine:boolean;mentioned:boolean;acknowledged:boolean};
export const discussionFields="id,tender_id,author_id,scope_key,parent_id,kind,body,mentions,acknowledged_by,created_at";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>validAssignee(v)&&v===v.toLowerCase();
export function parseDiscussion(v:unknown,actor:string):DiscussionInput|null{
 if(!record(v)||Object.keys(v).some(k=>!["id","visibility","kind","parentId","body","mentions"].includes(k))||!uuid(v.id)||!(v.visibility==="team"||v.visibility==="private")||!(v.kind==="comment"||v.kind==="decision")||!(v.parentId===null||uuid(v.parentId))||v.parentId===v.id||typeof v.body!=="string"||!v.body.trim()||v.body.trim().length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v.body)||!Array.isArray(v.mentions)||v.mentions.length>10||!v.mentions.every(x=>uuid(x)&&x!==actor)||new Set(v.mentions).size!==v.mentions.length||v.visibility==="private"&&v.mentions.length)return null;
 return {id:v.id,visibility:v.visibility,kind:v.kind,parentId:v.parentId,body:v.body.trim(),mentions:[...v.mentions].sort()};
}
export type DiscussionCursor={at:string;id:string};
export function parseDiscussionCursor(at:unknown,id:unknown):DiscussionCursor|null{
 return typeof at==="string"&&knownDate(at)&&uuid(id)?{at,id}:null;
}
export function projectDiscussion(raw:unknown,actor:string,scope:string):Discussion|null{
 if(!record(raw)||raw.scope_key!==scope||!uuid(raw.id)||!uuid(raw.tender_id)||!uuid(raw.author_id)||!(raw.parent_id===null||uuid(raw.parent_id))||!(raw.kind==="comment"||raw.kind==="decision")||typeof raw.body!=="string"||!raw.body.trim()||raw.body.length>2000||!Array.isArray(raw.mentions)||!raw.mentions.every(uuid)||!Array.isArray(raw.acknowledged_by)||!raw.acknowledged_by.every(uuid)||!knownDate(raw.created_at)||scope!=="team"&&(scope!==actor||raw.author_id!==actor||raw.mentions.length>0))return null;
 return {id:raw.id,tenderId:raw.tender_id,authorId:raw.author_id,parentId:raw.parent_id,kind:raw.kind,body:raw.body,mentions:raw.mentions,at:raw.created_at as string,mine:raw.author_id===actor,mentioned:raw.mentions.includes(actor),acknowledged:raw.acknowledged_by.includes(actor)};
}
