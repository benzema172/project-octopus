import {localPlanIndexSources,discoverLocalPlanIndex} from "./local-bip-plan-index";
import type {LocalSourceScope} from "./wagrowiec-source-scope";
import {PDF_BIP_SOURCES,discoverGenericBipPlans} from "./plan-discovery-bip-pdf";
/** Public BIP attachment indexes, not a purported nationwide plan API.
 * URLs are maintainer-verified, static seeds; no user-supplied host or redirects. */
const catalog=[
 {id:"gmina-wagrowiec",label:"Gmina Wągrowiec",url:"https://bip.gminawagrowiec.pl/wiadomosci/10218/wiadomosc/861051/plan_postepowan_o_udzielenie_zamowien_publicznych_w_2026_roku",kind:"idcom",site:"47096",index:"https://bip.gminawagrowiec.pl/wiadomosci/10218/lista/1/plan_postepowan_o_udzielenie_zamowien__informacje"},
 {id:"powiat-wagrowiecki",label:"Powiat Wągrowiecki",url:"https://www.bip.wagrowiec.pl/42%2Czamowienia-publiczne",kind:"powiat",site:"",index:null},
 {id:"golancz",label:"Miasto i Gmina Gołańcz",url:"https://bip.golancz.pl/wiadomosci/2/wiadomosc/903228/plan_postepowan_na_2026_rok_wersja_nr_3",kind:"idcom",site:"3083",index:"https://bip.golancz.pl/wiadomosci/2/lista/komunikaty"},
] as const;
export type PlanDiscoverySource=typeof catalog[number];
export type PlanDiscoveryCandidate={ref:string;family:string;version:number;sourceId:string;publisher:string;publisherAliases?:string[];evidence:string;attachment:string};
type DiscoveryResult={sourceId:string;label:string;url:string;status:"found"|"none"|"unavailable";references:number;indexStatus:"found"|"none"|"unavailable"|"not-applicable"};
export type PlanDiscovery={checkedAt:string;results:DiscoveryResult[];candidates:PlanDiscoveryCandidate[];deferredCandidates?:number};
const maxHtml=768*1024;
const fileRef=/^(\d{4})[-_]bzp[-_](\d{8})[-_](0[1-9]|[1-9]\d)[-_]p(?:-pdf)?\.pdf$/i;
export const planSources=()=>[...catalog,...PDF_BIP_SOURCES,...localPlanIndexSources()].map(({id,label,url})=>({id,label,url}));
export function parsePlanAttachmentLinks(html:string,source:PlanDiscoverySource){
 const found=new Map<string,PlanDiscoveryCandidate>();
 // Only href on actual anchors; scripts/comments/data attributes aren't evidence.
 const markup=html.replace(/<!--[\s\S]*?-->|<(?:script|style|template|noscript)\b[^>]*>[\s\S]*?<\/(?:script|style|template|noscript)>/gi,"");
 for(const anchor of markup.matchAll(/<a\b[^>]*>/gi)){
  const h=anchor[0].match(/\shref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);if(!h)continue;
  let u:URL;try{u=new URL((h[1]??h[2]).replace(/&amp;/g,"&"),source.url);}catch{continue;}
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash)continue;
  let path:string;try{path=decodeURIComponent(u.pathname);}catch{continue;}let file:string|undefined;
  if(source.kind==="idcom"&&u.hostname==="bip-v1-files.idcom-jst.pl")file=path.match(new RegExp("^/sites/"+source.site+"/wiadomosci/[0-9]+/files/([a-z0-9_.-]+)$","i"))?.[1];
  if(source.kind==="powiat"&&u.hostname==="www.bip.wagrowiec.pl")file=path.match(/^\/plik,\d+,([a-z0-9_.-]+)$/i)?.[1];
  const m=file?.match(fileRef);if(!m)continue;
  const family=m[1]+"/BZP "+m[2],ref=family+"/"+m[3]+"/P",version=Number(m[3]);
  if(!found.has(ref))found.set(ref,{ref,family,version,sourceId:source.id,publisher:source.label,evidence:source.url,attachment:u.href});
 }
 return [...found.values()];
}
async function fetchHtml(url:string,fetcher:typeof fetch){
 const signal=AbortSignal.timeout(7000);
 const r=await fetcher(url,{method:"GET",credentials:"omit",redirect:"error",cache:"no-store",headers:{Accept:"text/html","User-Agent":"TenderLoop public procurement plan discovery"},signal});
 const length=r.headers.get("content-length");
 if(!r.ok||r.redirected||r.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="text/html"||!r.body||(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxHtml))){await r.body?.cancel();throw Error("Index unavailable.");}
 const reader=r.body.getReader(),parts:Uint8Array[]=[];let total=0;try{for(;;){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>maxHtml){await reader.cancel();throw Error("Index too large.");}parts.push(value);}}finally{reader.releaseLock();}
 return Buffer.concat(parts,total).toString("utf8");
}
export function planArticleLinks(html:string,source:PlanDiscoverySource){
 if(!source.index)return [];
 const host=new URL(source.index).hostname,section=source.id==="gmina-wagrowiec"?"10218":"2";
 const urls=new Set<string>();
 const markup=html.replace(/<!--[\s\S]*?-->|<(?:script|style|template|noscript)\b[^>]*>[\s\S]*?<\/(?:script|style|template|noscript)>/gi,"");
 for(const anchor of markup.matchAll(/<a\b[^>]*>/gi)){
 const h=anchor[0].match(/\shref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);if(!h)continue;
 let u:URL;try{u=new URL((h[1]??h[2]).replace(/&amp;/g,"&"),source.index);}catch{continue;}
 if(u.protocol!=="https:"||u.hostname!==host||u.username||u.password||u.port||u.search||u.hash)continue;
 if(!new RegExp("^/wiadomosci/"+section+"/wiadomosc/[0-9]+/plan_postepowan_[a-z0-9_]+$").test(u.pathname)||!u.pathname.match(/(?:^|_)20[2-9][0-9](?:_|$)/))continue;
 if(u.href!==source.url)urls.add(u.href);
 }
 return [...urls].sort().reverse().slice(0,2);
}
export function latestDiscovered(candidates:PlanDiscoveryCandidate[]){
 const latest=new Map<string,PlanDiscoveryCandidate>();
 for(const c of candidates){const old=latest.get(c.family);if(!old||c.version>old.version)latest.set(c.family,c);}
 return [...latest.values()].sort((a,b)=>b.ref.localeCompare(a.ref));
}
/** Fair bounded selection: one newest family per publisher before a second.
 * Do not let a large city permanently crowd smaller authorities out of the scan. */
export function selectDiscoveredPlans(candidates:PlanDiscoveryCandidate[],now:Date,limit=60){
 const latest=latestDiscovered(candidates),groups=new Map<string,PlanDiscoveryCandidate[]>();
 for(const c of latest){const group=groups.get(c.sourceId)??[];group.push(c);groups.set(c.sourceId,group);}
 const ids=[...groups.keys()].sort(),rotation=ids.length?Math.floor(now.valueOf()/604800000)%ids.length:0;
 const ordered=[...ids.slice(rotation),...ids.slice(0,rotation)],selected:PlanDiscoveryCandidate[]=[];
 for(let i=0;i<limit&&selected.length<limit;i++){let found=false;for(const id of ordered){const c=groups.get(id)?.[i];if(c&&selected.length<limit){selected.push(c);found=true;}}if(!found)break;}
 return {candidates:selected,deferredCandidates:latest.length-selected.length};
}
export async function discoverOfficialPlans(fetcher:typeof fetch=fetch,sourceId?:string,scope?:LocalSourceScope):Promise<PlanDiscovery>{
 const now=new Date(),checkedAt=now.toISOString();
 const currentYear=Number(new Intl.DateTimeFormat("en",{timeZone:"Europe/Warsaw",year:"numeric"}).format(now));
 const generic=Promise.all(PDF_BIP_SOURCES.filter(s=>sourceId===undefined||s.id===sourceId).map(s=>discoverGenericBipPlans(s,fetcher,fetchHtml,currentYear)));
 const ordinary=await Promise.all(catalog.filter(s=>sourceId===undefined||s.id===sourceId).map(async s=>{
  const seed=fetchHtml(s.url,fetcher).then(html=>parsePlanAttachmentLinks(html,s)).catch(()=>null);
  const index=s.index?fetchHtml(s.index,fetcher).then(html=>planArticleLinks(html,s)).catch(()=>null):Promise.resolve([]);
  const [base,articles]=await Promise.all([seed,index]);
  const additional=await Promise.all((articles??[]).map(async url=>{
   try{return parsePlanAttachmentLinks(await fetchHtml(url,fetcher),{...s,url} as PlanDiscoverySource);}catch{return null;}
  }));
  const items=[...new Map([...(base??[]),...additional.flatMap(x=>x??[])].map(item=>[item.ref,item])).values()];
  const indexStatus=!s.index?"not-applicable":articles===null||additional.some(x=>x===null)?"unavailable":articles.length?"found":"none";
  return {result:{sourceId:s.id,label:s.label,url:s.url,status:base===null&&!items.length?"unavailable":items.length?"found":"none",indexStatus,references:items.length} as DiscoveryResult,items};
 }));
 const extraSources=localPlanIndexSources(scope).filter(s=>sourceId===undefined||s.id===sourceId);
 const extra:Awaited<ReturnType<typeof discoverLocalPlanIndex>>[]=[];
 for(let i=0;i<extraSources.length;i+=10)extra.push(...await Promise.all(extraSources.slice(i,i+10).map(s=>discoverLocalPlanIndex(s,fetcher,fetchHtml,currentYear))));
 const results=[...ordinary,...await generic,...extra];
 return {checkedAt,results:results.map(r=>r.result),...selectDiscoveredPlans(results.flatMap(r=>r.items),now)};
}
