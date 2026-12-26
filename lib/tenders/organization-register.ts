import {validPurchaseDate} from "./material-purchase-basis";
import {MARKET_HISTORY_LIMIT,observationPublication} from "./market-chronology";
import {money} from "./market-comparison";

export const ORGANIZATION_KEY="organization_book";
export const ORGANIZATION_CASE_LIMIT=100,ORGANIZATION_HISTORY_LIMIT=80,ORGANIZATION_ACTIVE_LIMIT=40;
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const txt=(v:unknown,n:number,min=1):v is string=>typeof v==="string"&&v.trim().length>=min&&v.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v);
const date=(v:unknown):v is string=>typeof v==="string"&&validPurchaseDate(v)&&v>="2000-01-01"&&v<="2199-12-31";
const stamp=(v:unknown):v is string=>txt(v,40)&&Number.isFinite(Date.parse(v));
const norm=(s:string)=>s.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
const cleanId=(s:unknown)=>typeof s==="string"&&/^[0-9 -]+$/.test(s)?s.replace(/[ -]/g,""):null;
const weighted=(s:string,w:number[])=>w.reduce((a,n,i)=>a+n*Number(s[i]),0)%11;
export function organizationNip(v:unknown){const s=cleanId(v);return s&&/^\d{10}$/.test(s)&&!/^0+$/.test(s)&&weighted(s,[6,5,7,2,3,4,5,6,7])===Number(s[9])?s:null;}
export function organizationRegon(v:unknown):string|null{const s=cleanId(v);if(!s||!/^\d{9}(?:\d{5})?$/.test(s)||/^0+$/.test(s))return null;
 const w=s.length===9?[8,9,2,3,4,5,6,7]:[2,4,8,5,0,9,7,3,6,1,2,4,8];
 return weighted(s,w)%10===Number(s.at(-1))&&(s.length===9||organizationRegon(s.slice(0,9))!==null)?s:null;
}
function safeUrl(v:unknown):string|null{
 if(!txt(v,1000))return null;
 try{const u=new URL(v);if(u.protocol!=="https:"||u.username||u.password||!u.hostname.includes(".")||/^(?:localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname)||u.port||[...u.searchParams.keys()].some(k=>/token|secret|password|signature|session|auth|key/i.test(k)))return null;return u.href;}catch{return null;}
}
const registryHosts=new Set(["wyszukiwarkaregon.stat.gov.pl","stat.gov.pl","bip.stat.gov.pl","new.stat.gov.pl","ekrs.ms.gov.pl","wyszukiwarka-krs.ms.gov.pl","prs.ms.gov.pl","biznes.gov.pl","www.biznes.gov.pl","ceidg.gov.pl","www.ceidg.gov.pl","podatki.gov.pl","www.podatki.gov.pl","ksef.podatki.gov.pl"]);
export type OrganizationRole="buyer"|"opening"|"award";
export type OrganizationCandidate={role:OrganizationRole;name:string;sourceUrl:string;eventId:string|null;publishedAt:string|null};
export type OrganizationCase={id:string;buyer?:string|null;source_url?:string|null;procedure_url?:string|null;published_at?:string|null};
export type OrganizationObservation={id:string;detail:unknown;created_at?:string|null};
const role=(v:unknown):v is OrganizationRole=>v==="buyer"||v==="opening"||v==="award";
const candidateKeys=["role","name","sourceUrl","eventId","publishedAt"];
function validCandidate(v:unknown):v is OrganizationCandidate{
 return obj(v)&&exact(v,candidateKeys)&&role(v.role)&&txt(v.name,250)&&safeUrl(v.sourceUrl)===v.sourceUrl&&(v.role==="buyer"?v.eventId===null&&(v.publishedAt===null||stamp(v.publishedAt)):uuid(v.eventId)&&stamp(v.publishedAt));
}
export const organizationCandidateKey=(c:OrganizationCandidate)=>JSON.stringify([c.role,c.name,c.sourceUrl,c.eventId,c.publishedAt]);
function newest(rows:readonly OrganizationObservation[]){
 if(!rows.length||rows.length>MARKET_HISTORY_LIMIT||rows.some(r=>!uuid(r.id)||!observationPublication(r.detail)))return null;
 const n=Math.max(...rows.map(r=>Date.parse(observationPublication(r.detail)!))),same=rows.filter(r=>Date.parse(observationPublication(r.detail)!)===n);
 // Same-source-time different records are ambiguous; never select one by name alone.
 return same.length===1?same[0]:null;
}
export function organizationCandidates(c:OrganizationCase,opening:readonly OrganizationObservation[],awards:readonly OrganizationObservation[]){
 const candidates:OrganizationCandidate[]=[],issues:string[]=[];
 const url=safeUrl(c.source_url)??safeUrl(c.procedure_url);
 if(txt(c.buyer,250)&&url)candidates.push({role:"buyer",name:c.buyer,sourceUrl:url,eventId:null,publishedAt:stamp(c.published_at)?c.published_at:null});
 else issues.push("Brak dokładnej nazwy lub publicznego źródła zamawiającego.");
 const x=newest(opening);
 if(x&&obj(x.detail)&&safeUrl(x.detail.sourceUrl)&&Array.isArray(x.detail.offers)&&x.detail.offers.length<=100){
  const valid=x.detail.offers.filter(o=>obj(o)&&txt(o.bidder,250)&&money(o.gross)!>0);
  for(const o of valid)if(valid.filter(y=>norm(y.bidder)===norm(o.bidder)).length===1)candidates.push({role:"opening",name:o.bidder,sourceUrl:safeUrl(x.detail.sourceUrl)!,eventId:x.id,publishedAt:observationPublication(x.detail)});
  if(valid.length!==x.detail.offers.length||valid.some(o=>valid.filter(y=>norm(y.bidder)===norm(o.bidder)).length!==1))issues.push("Niejednoznaczne lub niepełne nazwy ofert — pominięto je.");
 }else if(opening.length)issues.push("Nie ustalono jednoznacznego najnowszego otwarcia.");
 const a=newest(awards);
 if(a&&obj(a.detail)&&a.detail.outcome==="selected"&&txt(a.detail.bidder,250)&&money(a.detail.gross)!>0&&safeUrl(a.detail.sourceUrl))candidates.push({role:"award",name:a.detail.bidder,sourceUrl:safeUrl(a.detail.sourceUrl)!,eventId:a.id,publishedAt:observationPublication(a.detail)});
 else if(awards.length&&(!a||!obj(a.detail)||a.detail.outcome!=="cancelled"))issues.push("Nie ustalono jednoznacznego najnowszego wyboru.");
 return {candidates,issues};
}
export type OrganizationIdentity={name:string;nip:string|null;regon:string|null;sourceUrl:string;sourceDay:string;quote:string};
export type OrganizationLink={kind:"bind";id:string;candidate:OrganizationCandidate;identity:OrganizationIdentity;recordedAt:string;recordedBy:string};
export type OrganizationRevoke={kind:"revoke";id:string;target:string;reason:string;recordedAt:string;recordedBy:string};
export type OrganizationBook={schema:1;events:(OrganizationLink|OrganizationRevoke)[]};
const identKeys=["name","nip","regon","sourceUrl","sourceDay","quote"];
function hasName(quote:string,name:string){const q=norm(quote),n=norm(name);let p=q.indexOf(n);while(p>=0){const before=q[p-1],after=q[p+n.length];if((!before||!/[\p{L}\p{N}]/u.test(before))&&(!after||!/[\p{L}\p{N}]/u.test(after)))return true;p=q.indexOf(n,p+1);}return false;}
function quotedIds(quote:string,label:string){
 const re=new RegExp("\\b"+label+"\\s*[:=]?\\s*([0-9](?:[0-9 -]*[0-9])?)","gi");
 return [...quote.matchAll(re)].map(m=>m[1].replace(/[ -]/g,""));
}
function identity(raw:unknown,c:OrganizationCandidate):OrganizationIdentity|null{
 if(!obj(raw)||!exact(raw,identKeys)||!txt(raw.name,250)||!date(raw.sourceDay)||!txt(raw.quote,600)||/@|\b(?:PESEL|telefon|e-mail|rachunek bankowy)\b/i.test(raw.quote))return null;
 const n=raw.nip===null?null:organizationNip(raw.nip),r=raw.regon===null?null:organizationRegon(raw.regon),u=safeUrl(raw.sourceUrl);
 if((raw.nip!==null&&!n)||(raw.regon!==null&&!r)||(!n&&!r)||!u)return null;
 if(u!==c.sourceUrl&&(!registryHosts.has(new URL(u).hostname)||new URL(u).search||new URL(u).hash))return null;
 if(!hasName(raw.quote,c.name)||!hasName(raw.quote,raw.name))return null;
 const ns=quotedIds(raw.quote,"NIP"),rs=quotedIds(raw.quote,"REGON");
 if(n?(ns.length!==1||ns[0]!==n):ns.length!==0)return null;
 if(r?(rs.length!==1||rs[0]!==r):rs.length!==0)return null;
 return {name:raw.name.trim(),nip:n,regon:r,sourceUrl:u,sourceDay:raw.sourceDay,quote:raw.quote.trim()};
}
export function readOrganizationBook(checklist:unknown):OrganizationBook|null{
 if(!obj(checklist)||!Object.hasOwn(checklist,ORGANIZATION_KEY))return {schema:1,events:[]};
 const b=checklist[ORGANIZATION_KEY];if(!obj(b)||!exact(b,["schema","events"])||b.schema!==1||!Array.isArray(b.events)||b.events.length>ORGANIZATION_HISTORY_LIMIT)return null;
 const ids=new Set<string>(),active=new Map<string,OrganizationLink>(),revoked=new Set<string>(),events:OrganizationBook["events"]=[];
 for(const raw of b.events){
  if(!obj(raw)||!uuid(raw.id)||ids.has(raw.id)||!stamp(raw.recordedAt)||!uuid(raw.recordedBy))return null;
  ids.add(raw.id);
  if(raw.kind==="bind"){
   if(!exact(raw,["kind","id","candidate","identity","recordedAt","recordedBy"])||!validCandidate(raw.candidate))return null;
   const i=identity(raw.identity,raw.candidate),key=organizationCandidateKey(raw.candidate);
   if(!i||active.has(key))return null;
   const link:OrganizationLink={kind:"bind",id:raw.id,candidate:raw.candidate,identity:i,recordedAt:raw.recordedAt,recordedBy:raw.recordedBy};active.set(key,link);events.push(link);
  }else if(raw.kind==="revoke"){
   if(!exact(raw,["kind","id","target","reason","recordedAt","recordedBy"])||!uuid(raw.target)||revoked.has(raw.target)||!txt(raw.reason,300))return null;
   const prior=[...active.values()].find(x=>x.id===raw.target);if(!prior)return null;
   active.delete(organizationCandidateKey(prior.candidate));revoked.add(raw.target);events.push(raw as OrganizationRevoke);
  }else return null;
 }
 return active.size>ORGANIZATION_ACTIVE_LIMIT?null:{schema:1,events};
}
export function activeOrganizationLinks(book:OrganizationBook){const revoked=new Set(book.events.flatMap(e=>e.kind==="revoke"?[e.target]:[]));return book.events.filter((e):e is OrganizationLink=>e.kind==="bind"&&!revoked.has(e.id));}
export function appendOrganizationLink(book:OrganizationBook,raw:unknown,candidates:readonly OrganizationCandidate[],id:string,actor:string,at:string,today:string){
 if(!obj(raw)||!exact(raw,["candidateKey","identity","confirmed"])||typeof raw.candidateKey!=="string"||raw.confirmed!==true||!uuid(id)||!uuid(actor)||!stamp(at))return null;
 const c=candidates.find(x=>organizationCandidateKey(x)===raw.candidateKey);if(!c)return null;
 const i=identity(raw.identity,c),active=activeOrganizationLinks(book);
 if(!i||i.sourceDay>today||active.some(x=>organizationCandidateKey(x.candidate)===raw.candidateKey)||active.length>=ORGANIZATION_ACTIVE_LIMIT||book.events.length+active.length+2>ORGANIZATION_HISTORY_LIMIT)return null;
 // Preserve space to revoke every active relation without losing history.
 const next:OrganizationBook={schema:1,events:[...book.events,{kind:"bind",id,candidate:c,identity:i,recordedAt:at,recordedBy:actor}]};
 return readOrganizationBook({[ORGANIZATION_KEY]:next});
}
export function revokeOrganizationLink(book:OrganizationBook,id:string,reason:string,eventId:string,actor:string,at:string){
 if(!activeOrganizationLinks(book).some(x=>x.id===id)||!txt(reason,300)||!uuid(eventId)||!uuid(actor)||!stamp(at)||book.events.length>=ORGANIZATION_HISTORY_LIMIT)return null;
 return readOrganizationBook({[ORGANIZATION_KEY]:{schema:1,events:[...book.events,{kind:"revoke",id:eventId,target:id,reason:reason.trim(),recordedAt:at,recordedBy:actor}]}});
}
type RegistryMember={caseId:string;title:string;link:OrganizationLink};
export function organizationRegistry(rows:readonly {id:string;title:string;book:unknown}[],partial:boolean){
 const members:RegistryMember[]=[],invalid:string[]=[];
 for(const r of rows.slice(0,ORGANIZATION_CASE_LIMIT)){
  if(!uuid(r.id)||!txt(r.title,350)){invalid.push(r.id);continue;}
  const b=readOrganizationBook({[ORGANIZATION_KEY]:r.book});if(!b){invalid.push(r.id);continue;}
  activeOrganizationLinks(b).forEach(link=>members.push({caseId:r.id,title:r.title,link}));
 }
 const nipToRegon=new Map<string,Set<string>>(),regonToNip=new Map<string,Set<string>>();
 for(const {link:{identity:i}} of members)if(i.nip&&i.regon){
  const n=regonToNip.get(i.regon)??new Set<string>();n.add(i.nip);regonToNip.set(i.regon,n);
  if(i.regon.length===9){const r=nipToRegon.get(i.nip)??new Set<string>();r.add(i.regon);nipToRegon.set(i.nip,r);}
 }
 const groups=new Map<string,{key:string;nip:string|null;regon:string|null;names:Set<string>;members:RegistryMember[];conflict:boolean}>();
 for(const member of members){
  const i=member.link.identity;
  const rs=i.nip?nipToRegon.get(i.nip):undefined,ns=i.regon?regonToNip.get(i.regon):undefined;
  const conflict=(i.regon?.length!==14&&(rs?.size??0)>1)||(ns?.size??0)>1;
  let nip=i.nip,regon=i.regon;
  if(!conflict&&regon?.length===14&&!nip&&ns?.size===1)nip=[...ns][0];
  if(!conflict&&regon?.length!==14){
   // Pair identifiers only through a record that contains both, and never
   // use the parent NIP to merge a 14-digit local unit into a legal unit.
   const maybeNip=regon?regonToNip.get(regon):null;if(!nip&&maybeNip?.size===1)nip=[...maybeNip][0];
   const maybeRegon=nip?nipToRegon.get(nip):null;if(!regon&&maybeRegon?.size===1)regon=[...maybeRegon][0];
  }
  const inferredConflict=conflict||(regon?.length!==14&&nip!==null&&(nipToRegon.get(nip)?.size??0)>1)||(regon!==null&&(regonToNip.get(regon)?.size??0)>1);
  const key=inferredConflict?JSON.stringify(["conflict",i.nip,i.regon]):regon?.length===14?JSON.stringify(["local",regon]):JSON.stringify(["legal",nip,regon]);
  const g=groups.get(key)??{key,nip,regon,names:new Set<string>(),members:[],conflict:inferredConflict};
  g.names.add(i.name);g.names.add(member.link.candidate.name);g.members.push(member);groups.set(key,g);
 }
 return {partial:partial||rows.length>ORGANIZATION_CASE_LIMIT||invalid.length>0,invalid,groups:[...groups.values()].map(g=>({...g,names:[...g.names].sort((a,b)=>a.localeCompare(b,"pl"))})).sort((a,b)=>(a.names[0]??"").localeCompare(b.names[0]??"","pl")),memberCount:members.length};
}
