export type InventoryDocument={id:string;title:string;version?:number|string|null;source_url?:string|null;content_excerpt?:string|null;created_at?:string|null};
export const PACKAGE_TYPES=[['swz','SWZ / warunki zamówienia'],['boq','Przedmiar / kosztorys ofertowy'],['project','Projekt i rysunki'],['st','STWiOR / specyfikacje techniczne'],['contract','Projekt umowy'],['clarifications','Wyjaśnienia i zmiany']] as const;
export type PackageType=typeof PACKAGE_TYPES[number][0];
const normalize=(s:string)=>s.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/g,'l');
/** Classification by registered title, not a document-content determination. */
export function packageType(title:string):PackageType|null{
 const s=normalize(title).replace(/[_-]/g,' ');
 if(/\b(wyjasnieni\w*|odpowiedz\w*|modyfikacj\w*|zmian\w*|korekt\w*|sprostowani\w*)\b/.test(s))return 'clarifications';
 const matches:PackageType[]=[];
 if(/\bswz\b|\bspecyfikacj\w* warunkow zamowieni\w*/.test(s))matches.push('swz');
 if(/\bprzedmiar\w*\b|\bkosztorys\w* ofertow\w*/.test(s))matches.push('boq');
 if(/\bstwior\b|\bstwoir\b|\bspecyfikacj\w* techniczn\w*|\bst 0?\d+\b/.test(s))matches.push('st');
 if(/\bprojekt\w* umow\w*|\bwzor\w* umow\w*|\bumowa\b|\bpp(u|w)\b/.test(s))matches.push('contract');
 if(matches.includes('contract'))return matches.length===1?'contract':null;
 if(/\bprojekt\w*\b|\bdokumentacj\w* projektow\w*|\brysunk\w*\b|\bpzt\b|\bpab\b/.test(s))matches.push('project');
 return matches.length===1?matches[0]:null;
}
export function registeredSource(url:string|null|undefined){try{const u=new URL(url??'');return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function versionNumber(v:InventoryDocument['version']){const n=typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;return typeof n==='number'&&Number.isSafeInteger(n)&&n>=1?n:null;}
export function documentInventory(documents:readonly InventoryDocument[]){
 const groups=new Map<string,InventoryDocument[]>();
 for(const row of documents){const items=groups.get(row.title)??[];items.push(row);groups.set(row.title,items);}
 const packages=Array.from(groups.entries(),([title,items])=>{
  const versions=items.map(x=>versionNumber(x.version));const known=versions.filter((x):x is number=>x!==null);const max=known.length?Math.max(...known):null;
  const latest=max===null?[]:items.filter(x=>versionNumber(x.version)===max);
  const warnings:string[]=[];
  if(known.length!==items.length)warnings.push('Nieustalony numer wersji');
  if(new Set(known).size!==known.length)warnings.push('Powtórzony numer wersji — sprawdź źródło');
  if(max!==null&&new Set(known).size!==max)warnings.push('Nie wszystkie wcześniejsze numery wersji są widoczne');
  if(latest.length===1&&!registeredSource(latest[0].source_url))warnings.push('Brak poprawnego linku bieżącej zapisanej wersji');
  if(latest.length===1&&!latest[0].content_excerpt?.trim())warnings.push('Brak wyciągu bieżącej zapisanej wersji');
  return {title,type:packageType(title),items,latest:latest.length===1?latest[0]:null,max,warnings};
 });
 return {packages,limited:documents.length>=75,unknown:packages.filter(p=>p.type===null),types:PACKAGE_TYPES.map(([type,label])=>({type,label,packages:packages.filter(p=>p.type===type)}))};
}
