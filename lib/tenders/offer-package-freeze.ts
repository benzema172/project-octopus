import {auditOfferPackage,checkOfferFileLimits,OFFER_FORMATS,OFFER_TOTAL_BYTES,OFFER_FILE_BYTES,type OfferFile,type TaskReview,type FileReview} from "./offer-package-audit";
import type {SwzTaskBook} from "./swz-document-tasks";

export const PACKAGE_FREEZE_KEY="offer_package_freezes";
const MAX_ZIP=OFFER_TOTAL_BYTES+1024*1024;
type Member={name:string;size:number;sha256:string};
export type ZipEvidence={sha256:string;size:number;members:Member[]};
export type SignatureReview={status:"checked"|"not_required";basis:string};
export type FreezeRecord={schema:1;revision:number;documentKey:string;offerAnchor:string;bookRecordedAt:string;zip:ZipEvidence;signature:SignatureReview;recordedAt:string;recordedBy:string};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const txt=(x:unknown,n:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=n&&!/[\x00-\x1f\x7f]/u.test(x);
const safeName=(x:unknown):x is string=>txt(x,250)&&!/[\\/:\u202a-\u202e\u2066-\u2069]/u.test(x)&&x!=="."&&x!=="..";
const integer=(x:unknown,max:number):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0&&x<=max;
const sha=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(b))),x=>x.toString(16).padStart(2,"0")).join("");
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc=(b:Uint8Array)=>{let c=0xffffffff;for(const x of b)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
function bad():never{throw Error("ZIP niezgodny, uszkodzony lub nieobsługiwany. Wymagany zwykły płaski ZIP bez szyfrowania/ZIP64, zawierający dokładnie sprawdzone pliki.");}
function extras(b:Uint8Array){const v=new DataView(b.buffer,b.byteOffset,b.byteLength);let p=0;while(p<b.length){if(p+4>b.length)bad();const id=v.getUint16(p,true),n=v.getUint16(p+2,true);if(id===1||id===0x9901||id===0x7075||p+4+n>b.length)bad();p+=4+n;}}
async function inflate(b:Uint8Array,size:number){
 const result=new Uint8Array(size);
 const reader=new Blob([new Uint8Array(b)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
 let offset=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>size)bad();result.set(value,offset);offset+=value.length;}if(offset!==size)bad();return result;}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function inspectFinalZip(file:File,expected:readonly Member[]):Promise<ZipEvidence>{
 if(checkOfferFileLimits(expected)||!integer(file.size,MAX_ZIP)||!file.name.toLowerCase().endsWith(".zip")||new Set(expected.map(f=>f.name.toLocaleLowerCase("pl-PL"))).size!==expected.length||expected.some(f=>!safeName(f.name)||!hex(f.sha256)))bad();
 const b=new Uint8Array(await file.arrayBuffer());if(b.length!==file.size||b.length<22)bad();
 const v=new DataView(b.buffer),u16=(p:number)=>v.getUint16(p,true),u32=(p:number)=>v.getUint32(p,true);
 let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){e=i;break;}
 if(e<0||u16(e+4)||u16(e+6)||u16(e+8)!==expected.length||u16(e+10)!==expected.length)bad();
 const start=u32(e+16);if(start+u32(e+12)!==e)bad();
 let p=start;const seen=new Set<string>(),ranges:[number,number][]=[],members:Member[]=[];
 for(let i=0;i<expected.length;i++){
  if(p+46>e||u32(p)!==0x02014b50)bad();
  const flag=u16(p+8),method=u16(p+10),checksum=u32(p+16),compressed=u32(p+20),size=u32(p+24),nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),at=u32(p+42),next=p+46+nl+xl+cl;
  const mode=u32(p+38)>>>16;
  if(flag&~0x080e||![0,8].includes(method)||u16(p+34)||!nl||nl>1000||next>e||at+30>start||u32(at)!==0x04034b50||!integer(size,OFFER_FILE_BYTES)||!integer(compressed,MAX_ZIP)||(mode&0xf000)!==0&&(mode&0xf000)!==0x8000)bad();
  const raw=b.subarray(p+46,p+46+nl);if(!(flag&0x800)&&raw.some(x=>x>=128))bad();
  let name:string;try{name=new TextDecoder("utf-8",{fatal:true}).decode(raw);}catch{bad();}
  const match=expected.find(f=>f.name===name);if(!safeName(name)||seen.has(name)||!match||size!==match.size)bad();
  extras(b.subarray(p+46+nl,p+46+nl+xl));
  const ln=u16(at+26),lx=u16(at+28),begin=at+30+ln+lx,end=begin+compressed;
  if(ln!==nl||u16(at+6)!==flag||u16(at+8)!==method||end>start||!raw.every((x,j)=>b[at+30+j]===x)||(!(flag&8)&&(u32(at+14)!==checksum||u32(at+18)!==compressed||u32(at+22)!==size))||method===0&&compressed!==size)bad();
  extras(b.subarray(at+30+ln,begin));
  let recordEnd=end;if(flag&8){if(end+12>start)bad();const desc=u32(end)===0x08074b50?end+4:end;if(desc+12>start||u32(desc)!==checksum||u32(desc+4)!==compressed||u32(desc+8)!==size)bad();recordEnd=desc+12;}
  ranges.push([at,recordEnd]);seen.add(name);p=next;
  const bytes=method===0?b.subarray(begin,end):await inflate(b.subarray(begin,end),size);
  if(crc(bytes)!==checksum||await sha(bytes)!==match.sha256)bad();
  members.push({name,size,sha256:match.sha256});
 }
 ranges.sort((a,b)=>a[0]-b[0]);if(p!==e||ranges[0]?.[0]!==0||ranges.at(-1)?.[1]!==start||ranges.some((r,i)=>i>0&&r[0]!==ranges[i-1][1]))bad();
 return {sha256:await sha(b),size:b.length,members};
}
function parseZip(x:unknown):ZipEvidence|null{
 if(!obj(x)||!exact(x,["sha256","size","members"])||!hex(x.sha256)||!integer(x.size,MAX_ZIP)||!Array.isArray(x.members)||x.members.length<1||x.members.length>40)return null;
 const members:Member[]=[];for(const m of x.members){if(!obj(m)||!exact(m,["name","size","sha256"])||!safeName(m.name)||!integer(m.size,OFFER_FILE_BYTES)||!hex(m.sha256))return null;members.push({name:m.name,size:m.size,sha256:m.sha256});}
 if(checkOfferFileLimits(members)||new Set(members.map(m=>m.name.toLocaleLowerCase("pl-PL"))).size!==members.length||new Set(members.map(m=>m.sha256)).size!==members.length)return null;
 return {sha256:x.sha256,size:x.size,members};
}
function signature(x:unknown):SignatureReview|null{return obj(x)&&exact(x,["status","basis"])&&(x.status==="checked"||x.status==="not_required")&&txt(x.basis,300)?{status:x.status,basis:x.basis}:null;}
export function buildFreezeRecord(raw:unknown,book:SwzTaskBook,revision:number,actor:string,at:string):FreezeRecord|null{
 if(!obj(raw)||!exact(raw,["revision","zip","files","tasks","fileReviews","signature","confirmed"])||raw.revision!==revision||!integer(revision,1000000)||raw.confirmed!==true||!book.offerAnchor||!Array.isArray(raw.files)||!obj(raw.tasks)||!obj(raw.fileReviews))return null;
 const z=parseZip(raw.zip),s=signature(raw.signature);if(!z||!s||raw.files.length!==z.members.length)return null;
 const files:OfferFile[]=[];
 for(const f of raw.files){if(!obj(f)||!exact(f,["id","name","size","sha256","format","problem"])||!txt(f.id,100)||!safeName(f.name)||!integer(f.size,OFFER_FILE_BYTES)||!hex(f.sha256)||!OFFER_FORMATS.includes(f.format as never)||f.problem!==null||!z.members.some(m=>m.name===f.name&&m.size===f.size&&m.sha256===f.sha256))return null;files.push(f as OfferFile);}
 if(new Set(files.map(f=>f.id)).size!==files.length||new Set(files.map(f=>f.name)).size!==files.length)return null;
 const tasks:Record<string,TaskReview>=Object.create(null),reviews:Record<string,FileReview>=Object.create(null);
 for(const t of book.tasks.filter(t=>t.stage==="offer")){const r=raw.tasks[t.id];if(!obj(r)||!exact(r,["files","formats","formatBasis","contentConfirmed"])||!Array.isArray(r.files)||!r.files.length||r.files.length>40||r.files.some(id=>!files.some(f=>f.id===id))||!Array.isArray(r.formats)||r.formats.length>8||r.formats.some(f=>!OFFER_FORMATS.includes(f as never))||!txt(r.formatBasis,300)||r.contentConfirmed!==true)return null;tasks[t.id]=r as TaskReview;}
 for(const f of files){const r=raw.fileReviews[f.id];if(!obj(r)||!exact(r,["validity","validUntil","validityBasis"])||!["dated","not_required"].includes(String(r.validity))||typeof r.validUntil!=="string"||r.validUntil.length>10||!txt(r.validityBasis,300))return null;reviews[f.id]=r as FileReview;}
 if(!auditOfferPackage(book,files,tasks,reviews,true,true).ready)return null;
 return {schema:1,revision,documentKey:book.documentKey,offerAnchor:book.offerAnchor,bookRecordedAt:book.recordedAt,zip:z,signature:s,recordedAt:at,recordedBy:actor};
}
export function readFreezeHistory(checklist:unknown):FreezeRecord[]|null{
 if(!obj(checklist)||!Object.hasOwn(checklist,PACKAGE_FREEZE_KEY))return [];
 const h=checklist[PACKAGE_FREEZE_KEY];if(!Array.isArray(h)||h.length>10)return null;
 const records:FreezeRecord[]=[];for(const r of h){if(!obj(r)||!exact(r,["schema","revision","documentKey","offerAnchor","bookRecordedAt","zip","signature","recordedAt","recordedBy"])||r.schema!==1||!integer(r.revision,1000000)||!txt(r.documentKey,24000)||!txt(r.offerAnchor,40)||!txt(r.bookRecordedAt,40)||!txt(r.recordedAt,40)||!txt(r.recordedBy,100)||![r.offerAnchor,r.bookRecordedAt,r.recordedAt].every(d=>Number.isFinite(Date.parse(d))))return null;const z=parseZip(r.zip),s=signature(r.signature);if(!z||!s)return null;records.push({...r,zip:z,signature:s} as FreezeRecord);}return records;
}
export function freezeCurrent(r:FreezeRecord,book:SwzTaskBook|null,revision:number,pending:number,now:number){return !!book&&revision===r.revision&&!pending&&r.documentKey===book.documentKey&&r.offerAnchor===book.offerAnchor&&r.bookRecordedAt===book.recordedAt&&Date.parse(r.offerAnchor)>now;}
