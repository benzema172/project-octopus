export type InventoryDocument={id:string;title:string;version?:number|string|null;source_url?:string|null;content_excerpt?:string|null;created_at?:string|null};
export const PACKAGE_TYPES=[['swz','SWZ / warunki zamówienia'],['boq','Przedmiar / kosztorys ofertowy'],['project','Projekt i rysunki'],['st','STWiOR / specyfikacje techniczne'],['contract','Projekt umowy'],['clarifications','Wyjaśnienia i zmiany'],['opz','OPZ / PFU'],['notice','Ogłoszenie']] as const;
export type PackageType=typeof PACKAGE_TYPES[number][0];
export const INVENTORY_BRANCHES={architecture:"Architektura / ogólnobudowlana",structure:"Konstrukcja",sanitary:"Sanitarna / wod-kan",hvac:"Wentylacja, klimatyzacja, ogrzewanie",electrical:"Elektryczna",road:"Drogowa",telecom:"Teletechniczna",automation:"Automatyka",geotechnics:"Geotechnika"} as const;
export type InventoryBranch=keyof typeof INVENTORY_BRANCHES;
type BranchEvidence={branch:InventoryBranch;basis:"title"|"header";quote:string;documentId:string;version:number|null;offset:number|null};
const normalize=(s:string)=>s.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/g,'l');
const titleKey=(s:string)=>s.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
const words=(s:string)=>normalize(s).replace(/[^a-z0-9]+/gu," ").trim();
const LIMIT=150;
export function packageType(title:string):PackageType|null{
 const s=words(title);
 if(/\b(wyjasnieni\w*|odpowiedz\w*|modyfikacj\w*|zmian\w*|korekt\w*|sprostowani\w*)\b/.test(s))return 'clarifications';
 const matches:PackageType[]=[];
 if(/\bswz\b|\bsiwz\b|\bspecyfikacj\w* warunkow zamowieni\w*/.test(s))matches.push('swz');
 if(/\bprzedmiar\w*\b|\bkosztorys\w* ofertow\w*/.test(s))matches.push('boq');
 if(/\bstwior\b|\bstwoir\b|\bstwiorb\b|\bspecyfikacj\w* techniczn\w*|\bst 0?\d+\b/.test(s))matches.push('st');
 if(/\bprojekt\w* umow\w*|\bwzor\w* umow\w*|\bumowa\b|\bpp(u|w)\b/.test(s))matches.push('contract');
 if(/\b(?:opz|pfu)\b|\bopis przedmiot\w* zamowieni\w*|\bprogram funkcjonalno uzytkow\w*/u.test(s))matches.push('opz');
 if(/\bogloszeni\w*\b|\bbzp\b|\bted\b/u.test(s))matches.push('notice');
 if(matches.includes('contract'))return matches.length===1?'contract':null;
 if(/\bprojekt\w*\b|\bdokumentacj\w* projektow\w*|\brysunk\w*\b|\bpzt\b|\bpab\b/.test(s)&&!matches.includes('opz'))matches.push('project');
 return matches.length===1?matches[0]:null;
}
export function registeredSource(url:string|null|undefined){try{const u=new URL(url??'');return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function versionNumber(v:InventoryDocument['version']){const n=typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;return typeof n==='number'&&Number.isSafeInteger(n)&&n>=1?n:null;}
const explicitHeader=/^(?:swz\b|siwz\b|specyfikacja warunków zamówienia|przedmiar(?: robót)?\b|kosztorys ofertowy\b|projekt (?:budowlany|techniczny|wykonawczy|umowy|sanitarny|elektryczny)|dokumentacja projektowa|rysunek\b|stwi(?:or|orb)\b|specyfikacja techniczna|wzór umowy|opz\b|pfu\b|opis przedmiotu zamówienia|program funkcjonalno[\s-]*użytkowy|ogłoszenie o zamówieniu|wyjaśnienia|odpowiedzi na pytania|branża\b)/iu;
function headers(doc:InventoryDocument){const text=doc.content_excerpt?.slice(0,800)??"";const rows:{quote:string;offset:number}[]=[];for(const m of text.matchAll(/[^\r\n]+/gu)){const quote=m[0].trim();if(!quote||quote.startsWith("["))continue;if(rows.length>=4)break;if(quote.length>180)break;rows.push({quote,offset:(m.index??0)+m[0].indexOf(quote)});if(!explicitHeader.test(quote))break;}return rows.filter(r=>explicitHeader.test(r.quote));}
const branchPatterns:[InventoryBranch,RegExp][]=[
 ["architecture",/\b(?:architektur\w*|architektoniczn\w*|ogolnobudowlan\w*|branza budowlan\w*)\b/u],
 ["structure",/\b(?:konstrukcj\w*|konstrukcyjn\w*)\b/u],
 ["sanitary",/\b(?:sanitarn\w*|wod kan|wodociag\w*|kanalizacj\w* (?:sanitarn\w*|deszczow\w*)|instalacj\w* gazow\w*)\b/u],
 ["hvac",/\b(?:hvac|wentylacj\w*|klimatyzacj\w*|ogrzewan\w*|kotlown\w*|instalacj\w* grzewcz\w*)\b/u],
 ["electrical",/\b(?:elektrycz\w*|elektroenergetyczn\w*|oswietleni\w*)\b/u],
 ["road",/\b(?:drogow\w*|branza drog\w*|drog\w*|jezdni\w*)\b/u],
 ["telecom",/\b(?:teletechniczn\w*|telekomunikacyjn\w*|swiatlowod\w*|kanalizacj\w* kablow\w*)\b/u],
 ["automation",/\b(?:automatyk\w*|akpia|bms|scada)\b/u],
 ["geotechnics",/\b(?:geotechniczn\w*|geotechnik\w*|geologiczn\w*)\b/u],
];
const technical=new Set<PackageType>(["boq","project","st","opz"]);
function branches(doc:InventoryDocument,type:PackageType|null){
 const result:BranchEvidence[]=[],add=(basis:BranchEvidence["basis"],quote:string,offset:number|null)=>{for(const [branch,pattern] of branchPatterns){if(!pattern.test(words(quote))||result.some(e=>e.branch===branch&&e.basis===basis))continue;result.push({branch,basis,quote,documentId:doc.id,version:versionNumber(doc.version),offset});}};
 if(type&&technical.has(type))add("title",doc.title,null);
 for(const h of headers(doc))if(/^branża\b/iu.test(h.quote)||type&&technical.has(type)&&!!packageType(h.quote))add("header",h.quote,h.offset);
 return result;
}
const fileRevision=/^(.*?)(?:\s*[-_–]\s*|\s+)(?:rev(?:ision)?\.?|rew(?:izja)?\.?|wersja|v)\s*([0-9]{1,3})(?:\s*)(\.[a-z0-9]{1,7})?$/iu;
function revisionFamily(title:string){const m=fileRevision.exec(title.trim());return m&&m[1].trim().length>=5?{key:titleKey(m[1]+(m[3]??"")),label:m[2]}:null;}
export function documentInventory(documents:readonly InventoryDocument[],history?:{total:number|null;partial:boolean}){
 const read=documents.slice(0,LIMIT),groups=new Map<string,InventoryDocument[]>(),ids=new Map<string,number>();let invalid=0;
 for(const row of read){if(!row.id||!row.title?.trim()){invalid++;continue;}const key=titleKey(row.title),items=groups.get(key)??[];items.push(row);groups.set(key,items);ids.set(row.id,(ids.get(row.id)??0)+1);}
 const packages=Array.from(groups.entries(),([key,items])=>{
  const versions=items.map(x=>versionNumber(x.version)),known=versions.filter((x):x is number=>x!==null),max=known.length?Math.max(...known):null;
  const candidates=max===null?[]:items.filter(x=>versionNumber(x.version)===max),warnings:string[]=[];
  if(known.length!==items.length)warnings.push('Nieustalony numer wersji — nie wybieramy bieżącej');
  if(new Set(known).size!==known.length)warnings.push('Powtórzony numer wersji — sprawdź źródło');
  if(max!==null&&new Set(known).size!==max)warnings.push('Nie wszystkie wcześniejsze numery wersji są widoczne');
  if(items.some(x=>ids.get(x.id)!==1))warnings.push('Powtórzony identyfikator — nie wybieramy bieżącej');
  const latest=candidates.length===1&&known.length===items.length&&items.every(x=>ids.get(x.id)===1)?candidates[0]:null;
  if(latest&&!registeredSource(latest.source_url))warnings.push('Brak poprawnego linku bieżącej zapisanej wersji');
  if(latest&&!latest.content_excerpt?.trim())warnings.push('Brak wyciągu bieżącej zapisanej wersji');
  const title=latest?.title??items[0].title,typeTitle=packageType(title),h=latest?headers(latest):[],headerTypes=[...new Set(h.map(x=>packageType(x.quote)).filter((v):v is PackageType=>!!v))];
  const conflict=headerTypes.length>1||!!typeTitle&&headerTypes.length===1&&headerTypes[0]!==typeTitle;
  if(conflict)warnings.push("Tytuł i nagłówek wskazują różne typy — do weryfikacji");
  const type=conflict?null:typeTitle??(headerTypes.length===1?headerTypes[0]:null);
  const titleFamilies=revisionFamily(title);
  return {key,title,type,typeBasis:type===null?null:typeTitle?"title" as const:"header" as const,headerEvidence:h,items,latest,max,warnings,branches:latest?branches(latest,type):[],revisionFamily:titleFamilies};
 });
 const familyGroups=new Map<string,typeof packages>();for(const p of packages)if(p.revisionFamily){const arr=familyGroups.get(p.revisionFamily.key)??[];arr.push(p);familyGroups.set(p.revisionFamily.key,arr);}
 const revisionCandidates=[...familyGroups.values()].filter(g=>g.length>1&&new Set(g.map(p=>p.revisionFamily?.label)).size>1).map(g=>g.map(p=>({key:p.key,title:p.title,label:p.revisionFamily!.label,documentId:p.latest?.id??null})));
 const historyPartial=history?history.partial||history.total===null||history.total!==documents.length:false;
 return {packages,read:read.length,limited:documents.length>LIMIT,historyPartial,invalid,partial:historyPartial||documents.length>LIMIT||invalid>0||packages.some(p=>p.warnings.length>0),unknown:packages.filter(p=>p.type===null),types:PACKAGE_TYPES.map(([type,label])=>({type,label,packages:packages.filter(p=>p.type===type)})),revisionCandidates};
}
