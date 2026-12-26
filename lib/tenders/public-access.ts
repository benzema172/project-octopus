// Shared narrow schema: exported data never contains a workspace/case/actor ID.
export type PublicNotice={source:"bzp"|"ted";noticeNumber:string;title:string;publishedAt:string;officialUrl:string};
export type PublicSelection={id:string;record:PublicNotice};
export const PUBLIC_ACCESS_ENDPOINT="/api/tender-public/v1";
export const publicId=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
export const publicObject=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
export function publicNotice(x:unknown):PublicNotice|null{
 if(!publicObject(x)||Object.keys(x).sort().join(",")!=="noticeNumber,officialUrl,publishedAt,source,title")return null;
 const {source,noticeNumber,title,publishedAt,officialUrl}=x;
 if(typeof noticeNumber!=="string"||typeof title!=="string"||!title.trim()||title.length>350||typeof publishedAt!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(publishedAt)||!Number.isFinite(Date.parse(publishedAt))||typeof officialUrl!=="string")return null;
 if(source==="bzp"){if(!/^\d{4}\/BZP \d{8}\/01$/.test(noticeNumber)||!(officialUrl==="https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/"+encodeURIComponent(noticeNumber)||/^https:\/\/ezamowienia\.gov\.pl\/mo-client-board\/bzp\/notice-details\/id\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(officialUrl)))return null;}
 else if(source==="ted"){if(!/^\d{1,6}-\d{4}$/.test(noticeNumber)||officialUrl!=="https://ted.europa.eu/pl/notice/-/detail/"+noticeNumber)return null;}
 else return null;
 return {source,noticeNumber,title,publishedAt,officialUrl};
}
export function publicSelection(x:unknown):PublicSelection[]|null{
 if(!Array.isArray(x)||!x.length||x.length>5)return null;
 const out:PublicSelection[]=[];
 for(const a of x){if(!publicObject(a)||Object.keys(a).sort().join(",")!=="id,record"||!publicId(a.id) )return null;const id=a.id;if(out.some(v=>v.id.toLowerCase()===id.toLowerCase()))return null;const record=publicNotice(a.record);if(!record)return null;out.push({id,record});}
 return out;
}
export function publicReadResult(x:unknown){if(!publicObject(x)||x.state!=="ok"||!Array.isArray(x.records)||!x.records.length||x.records.length>5||!Number.isInteger(x.remaining)||Number(x.remaining)<0||Number(x.remaining)>19)return null;const records=x.records.map(publicNotice);if(records.some(r=>r===null))return null;return {records:records as PublicNotice[],remaining:Number(x.remaining)};}
