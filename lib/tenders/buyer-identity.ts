import {organizationNip,organizationRegon} from './organization-register';
export type BuyerIdentity={key:string;name:string;scheme:'NIP'|'REGON';identifier:string;basis:'bzp-1.4'|'ted-buyer-identifier'};
const norm=(s:string)=>s.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pl-PL');
export const sameBuyerName=(a:unknown,b:unknown)=>typeof a==='string'&&typeof b==='string'&&!!a.trim()&&norm(a)===norm(b);
const safeName=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=250&&!/[@\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
export function buyerIdentityKey(scheme:unknown,id:unknown){
 if(typeof id!=='string')return null;
 if(scheme==='NIP'&&organizationNip(id)===id)return 'NIP:'+id;
 if(scheme==='REGON'&&organizationRegon(id)===id)return 'REGON:'+id;
 return null;
}
export function validBuyerKey(key:unknown):key is string{if(typeof key!=='string')return false;const [scheme,id,...rest]=key.split(':');return !rest.length&&buyerIdentityKey(scheme,id)===key;}
export function readBuyerIdentity(raw:unknown):BuyerIdentity|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;const t=raw as Record<string,unknown>;
 if(Object.keys(t).sort().join(',')!=='basis,identifier,key,name,scheme'||!safeName(t.name)||!validBuyerKey(t.key)||buyerIdentityKey(t.scheme,t.identifier)!==t.key||(t.basis!=='bzp-1.4'&&t.basis!=='ted-buyer-identifier'))return null;
 return t as BuyerIdentity;
}
function identity(name:string,raw:string,basis:BuyerIdentity['basis']):BuyerIdentity|null{
 const m=/^(NIP|REGON)\s*[:=]?\s*(\d(?:[ -]?\d){8,13})$/i.exec(raw.trim());if(!m||!safeName(name))return null;
 const scheme=m[1].toUpperCase() as BuyerIdentity['scheme'],identifier=m[2].replace(/[ -]/g,''),key=buyerIdentityKey(scheme,identifier);return key?{key,name,scheme,identifier,basis}:null;
}
/** Only uniquely labelled original Section I, self-procurement, exact API buyer name.
 * Names and IDs in other sections, address, joint purchase, hidden HTML, ambiguous
 * or unlabeled numbers cannot establish an identity. */
export function extractBzpBuyerIdentity(text:string,buyer:string):BuyerIdentity|null{
 if(!safeName(buyer.trim())||!text||text.length>530000)return null;
 const start=[...text.matchAll(/\bSEKCJA\s+I\s*[-–—]\s*ZAMAWIAJĄCY\b/giu)],end=[...text.matchAll(/\bSEKCJA\s+II\s*[-–—]\s*INFORMACJE PODSTAWOWE\b/giu)];
 if(start.length!==1||end.length!==1||end[0].index!<=start[0].index!)return null;
 const s=text.slice(start[0].index!+start[0][0].length,end[0].index);if(s.length>20000)return null;
 const markers=[...s.matchAll(/(?:^|\s)(1\.\d{1,2}(?:\.\d{1,2})?)\.?\)\s*/gu)],fields=new Map<string,string[]>();
 for(let i=0;i<markers.length;i++){const m=markers[i],v=s.slice(m.index!+m[0].length,markers[i+1]?.index??s.length).trim();fields.set(m[1],[...(fields.get(m[1])??[]),v]);}
 const one=(key:string)=>fields.get(key)?.length===1?fields.get(key)![0]:null;
 if(!/^Rola zamawiającego\s*:?\s*Postępowanie prowadzone jest samodzielnie przez zamawiającego[.]?$/iu.test(one('1.1')??''))return null;
 const name=/^Nazwa zamawiającego\s*:\s*(.+)$/iu.exec(one('1.2')??'')?.[1]?.trim();
 const value=/^Krajowy Numer Identyfikacyjny\s*:\s*(.+)$/iu.exec(one('1.4')??'')?.[1];
 if(!name||!value||!sameBuyerName(name,buyer))return null;
 return identity(name,value,'bzp-1.4');
}
/** TED BT-501 is a registration identifier, not inherently a Polish NIP/REGON.
 * Do not infer the scheme from digit count. Only one explicitly labelled ID
 * and a single buyer name in each available language can establish a match. */
export function extractTedBuyerIdentity(raw:Record<string,unknown>,buyer:string):BuyerIdentity|null{
 const val=raw['buyer-identifier'],names=raw['buyer-name'];
 const ids=typeof val==='string'?[val]:Array.isArray(val)&&val.every(x=>typeof x==='string')?val:[];
 const single=(v:unknown)=>typeof v==='string'&&!!v.trim()||Array.isArray(v)&&v.length===1&&typeof v[0]==='string'&&!!v[0].trim();
 const singleName=single(names)||!!names&&typeof names==='object'&&!Array.isArray(names)&&Object.values(names).length>0&&Object.values(names).every(single);
 return ids.length===1&&singleName?identity(buyer.trim(),ids[0],'ted-buyer-identifier'):null;
}
