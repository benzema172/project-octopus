/** Manual, minimized notification intake; neither email identity nor a message header
 * establishes authenticity or a procurement outcome. No mailbox or platform requests. */
export const PLATFORM_MESSAGE_KIND="platform_message_logged";
export const PLATFORM_MESSAGE_LIMIT=50;
export const PLATFORM_MESSAGE_HEADER_LIMIT=64*1024;
export const PLATFORM_MESSAGE_TYPES={clarification:"Wyjaśnienia / odpowiedzi",amendment:"Zmiana dokumentacji",deadline:"Zmiana terminu",opening:"Otwarcie ofert",award:"Rozstrzygnięcie",cancellation:"Unieważnienie",other:"Inny komunikat"} as const;
export type PlatformMessageType=keyof typeof PLATFORM_MESSAGE_TYPES;
const hash=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const object=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
function text(x:unknown,max:number){return typeof x==="string"&&x.length<=max&&!/[\x00-\x1f\x7f]/u.test(x)&&x.trim()?x.trim():null;}
/** Strict conservative subset of RFC822 Message-ID. No case folding of id-left. */
export function normalizeMessageId(value:unknown){
 const s=text(value,512);if(!s)return null;
 const bare=s.startsWith("<")&&s.endsWith(">")?s.slice(1,-1):s;
 const m=/^([A-Za-z0-9!#$%&'*+\-/=?^_`{|}~.]+)@([A-Za-z0-9.-]+)$/.exec(bare);
 if(!m||m[1].startsWith(".")||m[1].endsWith(".")||m[1].includes("..")||!m[2].split(".").every(p=>/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(p)))return null;
 return m[1]+"@"+m[2].toLowerCase();
}
/** Only the first bounded header block is inspected locally; never MIME body or attachment. */
export function messageIdFromHeaders(raw:string){
 if(raw.length>PLATFORM_MESSAGE_HEADER_LIMIT)return null;
 const boundary=/\r?\n\r?\n/.exec(raw);if(!boundary)return null;
 const headers=raw.slice(0,boundary.index).replace(/\r?\n[ \t]+/g," ");
 const matches=headers.split(/\r?\n/).flatMap(line=>/^message-id:/i.test(line)?[line.slice(11).trim()]:[]);
 return matches.length===1?normalizeMessageId(matches[0]):null;
}
export async function platformMessageDigest(workspace:string,messageId:string){
 const normalized=normalizeMessageId(messageId);if(!uuid.test(workspace)||!normalized)throw Error("Nieprawidłowy identyfikator wiadomości.");
 const bytes=new TextEncoder().encode(JSON.stringify(["tender-platform-message-v1",workspace.toLowerCase(),normalized]));
 const d=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");
}
export type PlatformMessageCase={id:string;title:string;reference?:string|null;procedure_url?:string|null;source_url?:string|null};
export function publicCaseLink(value:unknown){
 const s=text(value,500);if(!s)return null;
 try{const u=new URL(s);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.port||u.pathname==="/"||u.pathname.includes("%"))return null;
 // Only a case URL already registered in the database will be accepted; never fetch it.
 return u.href.replace(/\/$/,"");
 }catch{return null;}
}
export function platformCaseIdentity(c:PlatformMessageCase){
 return {reference:text(c.reference,250),sourceUrl:publicCaseLink(c.procedure_url)||publicCaseLink(c.source_url)};
}
export type PlatformMessage={reference:string;sourceUrl:string;type:PlatformMessageType;receivedAt:string;digest:string;verification:"manual_unverified"};
const typeOf=(x:unknown):x is PlatformMessageType=>typeof x==="string"&&Object.hasOwn(PLATFORM_MESSAGE_TYPES,x);
const instant=(x:unknown)=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x&&x>="2000-01-01T00:00:00.000Z"?x:null;
export function receivedWarsaw(value:string){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
 const base=Date.parse(value+":00Z");if(!Number.isFinite(base))return null;
 const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
 const matches=[1,2].map(h=>new Date(base-h*3600000)).filter(d=>fmt.format(d).replace(" ","T")===value);
 return matches.length===1?matches[0].toISOString():null;
}
export function reviewPlatformMessage(input:unknown,c:PlatformMessageCase,now=new Date()):PlatformMessage|null{
 const d=object(input),i=platformCaseIdentity(c);if(!d||!i.reference||!i.sourceUrl||Object.keys(d).some(k=>!["reference","sourceUrl","type","receivedAt","digest","confirmed"].includes(k)))return null;
 const at=instant(d.receivedAt);
 if(d.confirmed!==true||text(d.reference,250)!==i.reference||publicCaseLink(d.sourceUrl)!==i.sourceUrl||!typeOf(d.type)||!at||at>now.toISOString()||typeof d.digest!=="string"||!hash.test(d.digest))return null;
 return {reference:i.reference,sourceUrl:i.sourceUrl,type:d.type,receivedAt:at,digest:d.digest,verification:"manual_unverified"};
}
export function readPlatformMessage(value:unknown):PlatformMessage|null{
 const d=object(value);if(!d||d.verification!=="manual_unverified"||!typeOf(d.type)||typeof d.digest!=="string"||!hash.test(d.digest))return null;
 const at=instant(d.receivedAt),r=text(d.reference,250),u=publicCaseLink(d.sourceUrl);
 return at&&r&&u?{reference:r,sourceUrl:u,type:d.type,receivedAt:at,digest:d.digest,verification:"manual_unverified"}:null;
}
export function samePlatformMessage(a:unknown,b:PlatformMessage){
 const old=readPlatformMessage(a);return Boolean(old&&old.digest===b.digest&&old.reference===b.reference&&old.sourceUrl===b.sourceUrl&&old.type===b.type&&old.receivedAt===b.receivedAt);
}
