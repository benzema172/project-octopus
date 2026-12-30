/** Exact links between original published BZP notices and their explicitly
 * cited procurement plan versions. Never a claim about latest publication,
 * scope, budget, or location of the other plan positions. */
export type NoticePlanReference={ref:string;positions:string[];positionsIncomplete:boolean;positionTitle?:string};
export type NoticePlanHint=NoticePlanReference&{
 noticeNumber:string;noticeUrl:string;title:string;publisher:string;location:"inside"|"borderline"|"mixed";
 publishedAt:string|null;workLocation:string|null;
};
export const NOTICE_PLAN_HINT_LIMIT=40;
const exactRef=/^20\d{2}\/BZP \d{8}\/(?:0[1-9]|[1-9]\d)\/P$/;
const exactNotice=/^20\d{2}\/BZP \d{8}\/01$/;
const position=/^[12]\.[123]\.[1-9]\d{0,3}$/;
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const s=(x:unknown,max:number)=>typeof x==="string"&&x.trim()&&x.length<=max?x.trim():null;
export function officialNoticeUrl(url:unknown,notice:unknown):string|null{
 if(typeof url!=="string"||typeof notice!=="string"||!exactNotice.test(notice))return null;
 try{const u=new URL(url);if(u.protocol!=="https:"||u.hostname!=="ezamowienia.gov.pl"||u.username||u.password||u.port||u.search||u.hash)return null;
 return /^\/mo-client-board\/bzp\/notice-details\/id\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(u.pathname)||u.pathname==="/mo-client-board/bzp/notice-details/"+encodeURIComponent(notice)?u.href:null;
 }catch{return null;}
}
export const officialNoticePlanUrl=(ref:string)=>exactRef.test(ref)?"https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?"+new URLSearchParams({bzpNoticeNumber:ref}):null;
export function readNoticePlanReference(value:unknown):NoticePlanReference|null{
 const o=obj(value);
 if(typeof o.ref!=="string"||!exactRef.test(o.ref)||!Array.isArray(o.positions)||o.positions.length>12||!o.positions.every(x=>typeof x==="string"&&position.test(x))||new Set(o.positions).size!==o.positions.length||typeof o.positionsIncomplete!=="boolean")return null;
 const positionTitle=o.positionTitle===undefined?undefined:s(o.positionTitle,350);
 if(o.positionTitle!==undefined&&(!positionTitle||o.positions.length!==1||o.positionsIncomplete))return null;
 return {ref:o.ref,positions:o.positions as string[],positionsIncomplete:o.positionsIncomplete||!o.positions.length,...(positionTitle&&{positionTitle})};
}
export function extractNoticePlanReference(text:string):NoticePlanReference|null{
 if(!text||text.length>512*1024)return null;
 // Only original labelled section II fields. Absent or contradictory fields
 // are unknown, not "no plan". Reject duplicated section fields.
 const headings=[...text.matchAll(/\bSEKCJA\s+([IVXLCDM]+)\b/giu)];
 const second=headings.filter(h=>h[1].toUpperCase()==="II");
 const third=headings.filter(h=>h[1].toUpperCase()==="III");
 if(second.length!==1||third.length!==1)return null;
 const h=second[0],next=headings[headings.indexOf(h)+1];
 if(!next||next!==third[0]||next.index!-h.index!>32000)return null;
 const sectionMatch=/^\s*[-–—]\s*INFORMACJE PODSTAWOWE\s*/iu.exec(text.slice(h.index!+h[0].length,next.index));
 if(!sectionMatch)return null;
 const section=text.slice(h.index!+h[0].length+sectionMatch[0].length,next.index);
 const list=[...section.matchAll(/(?<![.\d])\b2\.(\d{1,2})\.?\)\s*/gu)];
 const fields=new Map<string,string[]>();for(let i=0;i<list.length;i++){
  const m=list[i],start=m.index!+m[0].length,end=list[i+1]?.index??section.length;
  const content=section.slice(start,end).trim();
  fields.set(m[1],[...(fields.get(m[1])??[]),content]);
 }
 const field=(k:string,heading:RegExp)=>{const a=fields.get(k);return a?.length===1&&heading.test(a[0])?a[0].replace(heading,"").trim():null;};
 const flag=field("8",/^Zamówienie albo umowa ramowa zostały ujęte w planie postępowań\s*[:.]?\s*/iu);
 const ref=field("9",/^Numer planu postępowań w BZP\s*[:.]?\s*/iu);
 if(flag!=="Tak"||!ref||!exactRef.test(ref))return null;
 const raw=field("10",/^Identyfikator(?:y)? pozycji planu postępowań\s*[:.]?\s*/iu);
 const leading=raw?.match(/^([12]\.[123]\.[1-9]\d{0,3})(?=\s|$)/u)?.[1];
 // A flattened HTML field may include other position-like strings inside its
 // title. One exact leading identifier is safe; don't invent a full list.
 const all=raw?.match(/\b[12]\.[123]\.[1-9]\d{0,3}(?=\s|$)/gu)??[];
 const positions=leading&&all.length===1?[leading]:[];
 const positionTitle=positions.length===1&&raw?s(raw.slice(positions[0].length).trim(),350):null;
 return {ref,positions,positionsIncomplete:!positions.length,...(positionTitle&&{positionTitle})};
}
export function readNoticePlanHint(value:unknown):NoticePlanHint|null{
 const o=obj(value),r=readNoticePlanReference(o),noticeNumber=s(o.noticeNumber,50),noticeUrl=officialNoticeUrl(o.noticeUrl,noticeNumber),title=s(o.title,350),publisher=s(o.publisher,250);
 if(!r||!noticeNumber||!noticeUrl||!title||!publisher||!(o.location==="inside"||o.location==="borderline"||o.location==="mixed"))return null;
 return {...r,noticeNumber,noticeUrl,title,publisher,location:o.location,publishedAt:typeof o.publishedAt==="string"&&Number.isFinite(Date.parse(o.publishedAt))?o.publishedAt:null,workLocation:s(o.workLocation,250)};
}
export type NoticePlanHints={total:number;items:NoticePlanHint[]};
export function collectNoticePlanHints(hints:readonly NoticePlanHint[],limit=NOTICE_PLAN_HINT_LIMIT):NoticePlanHints{
 const byKey=new Map<string,NoticePlanHint>(),conflicting=new Set<string>();
 for(const h of hints){const v=readNoticePlanHint(h);if(!v)continue;const prior=byKey.get(v.noticeNumber);
  if(prior&&prior.ref!==v.ref){conflicting.add(v.noticeNumber);continue;}
  if(prior){if(JSON.stringify(prior.positions)!==JSON.stringify(v.positions)||prior.positionsIncomplete!==v.positionsIncomplete||prior.positionTitle&&v.positionTitle&&prior.positionTitle!==v.positionTitle){const {positionTitle:ignored,...rest}=prior;void ignored;byKey.set(v.noticeNumber,{...rest,positions:[],positionsIncomplete:true});}else if(!prior.positionTitle&&v.positionTitle)byKey.set(v.noticeNumber,{...prior,positionTitle:v.positionTitle});}
  else byKey.set(v.noticeNumber,v);
 }
 const ordered=[...byKey.values()].filter(v=>!conflicting.has(v.noticeNumber)).sort((a,b)=>a.location===b.location?(Date.parse(b.publishedAt??"")||0)-(Date.parse(a.publishedAt??"")||0)||a.noticeNumber.localeCompare(b.noticeNumber):a.location==="inside"?-1:b.location==="inside"?1:a.location.localeCompare(b.location));
 return {total:ordered.length,items:ordered.slice(0,Math.max(0,Math.min(NOTICE_PLAN_HINT_LIMIT,limit)))};
}
export function readNoticePlanHints(value:unknown):NoticePlanHints|null{
 const o=obj(value);
 if(!Array.isArray(o.items)||o.items.length>NOTICE_PLAN_HINT_LIMIT||typeof o.total!=="number"||!Number.isSafeInteger(o.total)||o.total<o.items.length)return null;
 const items=o.items.map(readNoticePlanHint).filter((x):x is NoticePlanHint=>x!==null);
 return {total:o.total,items:collectNoticePlanHints(items).items};
}
/** A public, explicitly verified city plan starting reference (23 Dec 2026).
 * Not a guessed latest version, separate from automatic BIP sources. */
export const WAGROWIEC_CITY_PLAN={publisher:"Gmina Miejska Wągrowiec",ref:"2026/BZP 00021261/14/P",publicationDate:"2026-12-10",checkedDate:"2026-12-23",source:officialNoticePlanUrl("2026/BZP 00021261/14/P")!};
export function recentNoticePlanHints(summaries:readonly unknown[]){
 const hints:NoticePlanHint[]=[];let availableRuns=0,truncatedRuns=0;
 for(const summary of summaries.slice(0,5)){const r=readNoticePlanHints(obj(summary).noticePlanHints);if(!r)continue;availableRuns++;if(r.total>r.items.length)truncatedRuns++;hints.push(...r.items);}
 // Keep up to forty source evidence rows, ranked local confirmed first.
 const result=collectNoticePlanHints(hints);
 return {...result,availableRuns,truncatedRuns};
}
