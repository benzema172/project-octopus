/** Two maintained official municipal BIP layouts with generic PDF attachment
 * filenames. The plan number is read from the actual original first page, not
 * guessed from CMS ids, title, year, or publication order. No user URL input. */
import {getDocumentProxy} from "unpdf";
export const PDF_BIP_SOURCES=[
 {id:"rogozno",label:"Gmina Rogoźno",url:"https://bip.rogozno.pl/zamowienia-publiczne.html",kind:"rogozno"},
 {id:"damaslawek",label:"Gmina Damasławek",url:"https://damaslawek.nowoczesnagmina.pl/kategorie/118-plan-postepowan",kind:"damaslawek"},
] as const;
export type PdfBipSource=typeof PDF_BIP_SOURCES[number];
type GenericLink={url:string;year:number};
type PdfLink={url:string;ordinal:number};
const MAX_PDF=2*1024*1024;
const MAX_HEADER_ITEMS=2000;
const plain=(v:string)=>v.trim().replace(/\s+/gu," ");
export type PdfPlanIdentity={ref:string;planYear:number;publicationDate:string;publisher:string};
const removeInactive=(html:string)=>html.replace(/<!--[\s\S]*?-->|<(?:script|style|template|noscript)\b[^>]*>[\s\S]*?<\/(?:script|style|template|noscript)>/gi,"");
function attribute(tag:string,key:string){return new RegExp("\\s"+key+"\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')","i").exec(tag)?.slice(1).find(x=>x!==undefined)?.replace(/&amp;/g,"&")??null;}
function anchors(html:string,base:string){
 const markup=removeInactive(html),rows:{url:URL;title:string;text:string}[]=[];
 for(const a of markup.matchAll(/<a\b[^>]*>/gi)){
  const href=attribute(a[0],"href");if(!href)continue;
  let url:URL;try{url=new URL(href,base);}catch{continue;}
  if(url.protocol!=="https:"||url.username||url.password||url.port||url.hash)continue;
  const from=a.index!+a[0].length,closing=markup.indexOf("</a>",from);
  const text=closing<0?"":plain(markup.slice(from,Math.min(closing,from+800)).replace(/<[^<>]*>/g," "));
  rows.push({url,title:attribute(a[0],"title")??"",text});
 }
 return rows;
}
/** Only explicitly linked current/next-year plan articles, never guessed URLs. */
export function genericPlanYearLinks(html:string,source:PdfBipSource,currentYear:number):GenericLink[]{
 const links=new Map<number,GenericLink>();
 for(const {url} of anchors(html,source.url)){
  if(url.hostname!==new URL(source.url).hostname)continue;
  let year:number|undefined;
  if(source.kind==="rogozno"){
   const m=/^\/zamowienia-publiczne-(20\d{2})\.html$/.exec(url.pathname);
   if(m&&!url.search)year=Number(m[1]);
  }else{
   const m=/^\/kategorie\/\d+-(20\d{2})\/artykuly\/\d+-plan-postepowan-o-udzielenie-zamowien-na-rok-(20\d{2})$/.exec(url.pathname);
   if(m&&m[1]===m[2]&&(!url.search||url.search==="?lang=PL"))year=Number(m[1]);
  }
  if(year!==currentYear&&year!==currentYear+1)continue;
  if(source.kind==="damaslawek")url.search="?lang=PL";
  const existing=links.get(year);if(existing&&existing.url!==url.href)throw Error("Niejednoznaczne strony roku planu.");
  if(!existing)links.set(year,{url:url.href,year});
 }
 return [...links.values()].sort((a,b)=>b.year-a.year).slice(0,2);
}
export function latestGenericPlanAttachment(html:string,source:PdfBipSource,page:GenericLink):PdfLink|null{
 const candidates:PdfLink[]=[];
 for(const {url,title,text} of anchors(html,page.url)){
  if(url.search)continue;
  if(source.kind==="rogozno"){
   if(url.hostname!=="bip.rogozno.pl"||!/^\/files\/file_add\/download\/\d+_plan-(?:postepowan|zamowien)[a-z0-9_-]*\.pdf$/i.test(url.pathname))continue;
   const m=/^Plan postępowań nr\s+([1-9]\d?)$/iu.exec(text);
   if(m)candidates.push({url:url.href,ordinal:Number(m[1])});
   else if(new RegExp("^Plan postępowań(?: o udzielenie zamówień)? na (?:rok )?"+page.year+"(?: rok| r\\.)?$","iu").test(text))candidates.push({url:url.href,ordinal:1});
  }else{
   if(url.hostname!=="damaslawek-api.nowoczesnagmina.pl"||!/^\/api\/attachments\/[1-9]\d{0,8}$/.test(url.pathname))continue;
   // CMS label, not a purported BZP version; the actual PDF header is authoritative.
   const m=new RegExp("^Plan postępowań o udzielenie zamówień na rok "+page.year+"(?:-aktualizacja(?:-([1-9]\\d?))?)?\\.pdf$","iu").exec(title.trim());
   if(m)candidates.push({url:url.href,ordinal:m[1]?Number(m[1])+1:/aktualizacja/iu.test(title)?2:1});
  }
 }
 const unique=[...new Map(candidates.map(x=>[x.url,x])).values()].sort((a,b)=>b.ordinal-a.ordinal||a.url.localeCompare(b.url));
 return unique.length&&!(unique[1]?.ordinal===unique[0].ordinal)?unique[0]:null;
}
export function parseGenericPlanIdentity(items:readonly string[],source:PdfBipSource,expectedYear:number):PdfPlanIdentity{
 const rows=items.map(plain).filter(Boolean);
 const idx=rows.indexOf("Plan postępowań o udzielenie zamówień na rok");
 const header=rows.filter(s=>/^Zamieszczony w Biuletynie Zamówień Publicznych w dniu /.test(s));
 const m=header.length===1?header[0].match(/^Zamieszczony w Biuletynie Zamówień Publicznych w dniu (\d{1,2})\.(\d{1,2})\.(20\d{2}) nr (20\d{2}\/BZP \d{8}\/(?:0[1-9]|[1-9]\d)\/P)$/):null;
 const year=idx>=0?rows.slice(idx+1,idx+5).join(""):"";
 const version=idx>=0&&rows[idx+5]==="Wersja nr"&&/^\d{1,2}$/.test(rows[idx+6]??"")?Number(rows[idx+6]):null;
 const names=rows.filter(s=>s.startsWith("Nazwa: "));
 const publicationDate=m?m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0"):"";
 if(!m||Number(year)!==expectedYear||!/^20\d{2}$/.test(year)||!rows.slice(idx+1,idx+5).every(s=>/^\d$/.test(s))||!version||version!==Number(m[4].split("/")[2])||names.length!==1||names[0]!=="Nazwa: "+source.label||!Number.isFinite(Date.parse(publicationDate))||new Date(publicationDate).toISOString().slice(0,10)!==publicationDate)throw Error("Nie potwierdzono tożsamości planu BZP.");
 return {ref:m[4],planYear:expectedYear,publicationDate,publisher:source.label};
}
export async function inspectGenericPlanPdf(bytes:Uint8Array,source:PdfBipSource,year:number){
 if(!bytes.length||bytes.length>MAX_PDF||new TextDecoder().decode(bytes.subarray(0,5))!=="%PDF-")throw Error("Nieprawidłowy PDF.");
 const pdf=await getDocumentProxy(bytes);
 try{
  if(pdf.numPages<1||pdf.numPages>200)throw Error("Nieprawidłowy zakres PDF.");
  const first=await pdf.getPage(1),text=await first.getTextContent(),items:string[]=[];let total=0;
  for(const item of text.items){if(!("str" in item))continue;total+=item.str.length;if(total>25000||items.length>=MAX_HEADER_ITEMS)throw Error("Limit nagłówka PDF.");if(item.str.trim())items.push(item.str);}
  return parseGenericPlanIdentity(items,source,year);
 }finally{await pdf.loadingTask.destroy();}
}
async function fetchBoundedPdf(source:PdfBipSource,link:PdfLink,fetcher:typeof fetch){
 // Links originate exclusively from the source-specific parser; revalidate
 // at the fetch boundary, including the single observed Nefeni redirect.
 const u=new URL(link.url);
 const allowed=source.kind==="rogozno"?u.hostname==="bip.rogozno.pl"&&/^\/files\/file_add\/download\/\d+_plan-(?:postepowan|zamowien)[a-z0-9_-]*\.pdf$/i.test(u.pathname):u.hostname==="damaslawek-api.nowoczesnagmina.pl"&&/^\/api\/attachments\/[1-9]\d{0,8}$/.test(u.pathname);
 if(!allowed||u.protocol!=="https:"||u.port||u.username||u.password||u.search||u.hash)throw Error("Nieprawidłowy odnośnik planu.");
 const signal=AbortSignal.timeout(9000),options={method:"GET",credentials:"omit",cache:"no-store",headers:{Accept:"application/pdf, application/download","User-Agent":"TenderLoop public procurement plan discovery"},signal} as const;
 let r=await fetcher(u.href,{...options,redirect:"manual"}),actual=u.href;
 if([301,302,303,307,308].includes(r.status)){
  const expected=source.kind==="damaslawek"?"https://damaslawek-docrepo-api.nowoczesnagmina.pl/api/files/"+u.pathname.split("/").at(-1):null;
  const location=r.headers.get("location");await r.body?.cancel();
  if(!expected||location!==expected)throw Error("Niedozwolone przekierowanie PDF.");
  r=await fetcher(expected,{...options,redirect:"error"});actual=expected;
 }
 const mime=r.headers.get("content-type")?.split(";")[0].trim().toLowerCase(),length=r.headers.get("content-length");
 if(!r.ok||r.redirected||!(mime==="application/pdf"||source.kind==="rogozno"&&mime==="application/download")||!r.body||(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_PDF))){await r.body?.cancel();throw Error("Niedostępny PDF planu.");}
 const reader=r.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{for(;;){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_PDF){await reader.cancel();throw Error("Limit PDF.");}parts.push(value);}}finally{reader.releaseLock();}
 return {bytes:new Uint8Array(Buffer.concat(parts,total)),actual};
}
export async function discoverGenericBipPlans(source:PdfBipSource,fetcher:typeof fetch,fetchHtml:(url:string,fetcher:typeof fetch)=>Promise<string>,currentYear:number,inspect:typeof inspectGenericPlanPdf=inspectGenericPlanPdf){
 const empty={result:{sourceId:source.id,label:source.label,url:source.url,status:"unavailable" as const,indexStatus:"unavailable" as const,references:0},items:[]};
 try{
  const index=await fetchHtml(source.url,fetcher),pages=genericPlanYearLinks(index,source,currentYear);
  const observed=await Promise.all(pages.map(async page=>{
   try{
    const html=await fetchHtml(page.url,fetcher),link=latestGenericPlanAttachment(html,source,page);
    if(!link)return null;
    const {bytes,actual}=await fetchBoundedPdf(source,link,fetcher),identity=await inspect(bytes,source,page.year);
    const family=identity.ref.slice(0,-5),version=Number(identity.ref.split("/")[2]);
    // The CMS ordinal is only a selection hint. If it contradicts the actual
    // version, don't claim the latest selected plan from this page.
    if(version!==link.ordinal)return null;
    return {ref:identity.ref,family,version,sourceId:source.id,publisher:source.label,evidence:page.url,attachment:actual};
   }catch{return null;}
  }));
  const items=observed.flatMap(x=>x?[x]:[]);
  const failed=observed.some(x=>x===null);
  return {result:{sourceId:source.id,label:source.label,url:source.url,status:items.length?"found" as const:failed?"unavailable" as const:"none" as const,indexStatus:failed?"unavailable" as const:pages.length?"found" as const:"none" as const,references:items.length},items};
 }catch{return empty;}
}
