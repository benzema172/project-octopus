import manifest from "../../public/tender-semantic-v1/manifest.json";
export const SEMANTIC_PATH="/tender-semantic-v1/";
export const SEMANTIC_MAX_ITEMS=100;
export const SEMANTIC_MAX_QUERY=500;
export const SEMANTIC_MAX_TEXT=1500;
export type SemanticCase={id:string;title:string;search_reason?:string|null};
export type SemanticRow={id:string;score:number};
export const SEMANTIC_BYTES=manifest.files.filter(f=>f.name!=="LICENSE").reduce((n,f)=>n+f.size,0);
export async function fetchSemanticAsset(name:"model.safetensors"|"tokenizer.json",signal:AbortSignal,onBytes:(count:number)=>void){
 const spec=manifest.files.find(file=>file.name===name);
 if(!spec)throw Error("Nieznany plik modelu.");
 const response=await fetch(SEMANTIC_PATH+name,{signal,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"force-cache"});
 if(!response.ok||!response.body)throw Error("Nie udało się pobrać modelu z Octopusa.");
 const out=new Uint8Array(spec.size),reader=response.body.getReader();
 let received=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   if(!value||received+value.length>spec.size)throw Error("Zasób modelu przekracza zadeklarowany rozmiar.");
   out.set(value,received);received+=value.length;onBytes(value.length);
  }
  if(received!==spec.size)throw Error("Niepełny plik modelu.");
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(signal.aborted)throw Error("Pobieranie anulowane.");
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",out)),v=>v.toString(16).padStart(2,"0")).join("");
 if(hash!==spec.sha256)throw Error("Niezgodna suma SHA-256 modelu.");
 return out.buffer;
}
export function localSemanticItems(cases:SemanticCase[]){
 return cases.slice(0,SEMANTIC_MAX_ITEMS).map(c=>({id:c.id,text:[c.title,c.search_reason].filter(Boolean).join(" ").slice(0,SEMANTIC_MAX_TEXT)}));
}
export function validateSemanticRows(value:unknown,ids:Set<string>):SemanticRow[]{
 if(!Array.isArray(value)||value.length>ids.size)throw Error("Nieprawidłowy wynik modelu.");
 const seen=new Set<string>();
 return value.map((r:unknown)=>{
  if(!r||typeof r!=="object")throw Error("Nieprawidłowy wynik modelu.");
  const {id,score}=r as Partial<SemanticRow>;
  if(typeof id!=="string"||!ids.has(id)||seen.has(id)||typeof score!=="number"||!Number.isFinite(score)||score < -1||score>1)throw Error("Nieprawidłowy wynik modelu.");
  seen.add(id);return{id,score};
 }).sort((a,b)=>b.score-a.score);
}

/** Read only the already-authorized workspace index, at most three pages.
 * Do not pass the local semantic query to the index fetcher. A cursor can
 * expire or data may change mid-read: never claim full coverage in that case. */
export const SEMANTIC_MAX_PAGES=3;
export const SEMANTIC_MAX_CANDIDATES=SEMANTIC_MAX_ITEMS*SEMANTIC_MAX_PAGES;
export type SemanticIndexPage={cases:SemanticCase[];total:number;asOf:string;nextCursor:string|null;hasMore:boolean};
export type SemanticCoverage={cases:SemanticCase[];total:number;pages:number;asOf:string;complete:boolean};
export async function collectSemanticCandidates(read:(cursor:string|null,signal:AbortSignal)=>Promise<SemanticIndexPage>,signal:AbortSignal,onProgress:(count:number,total:number)=>void):Promise<SemanticCoverage>{
 const candidates=new Map<string,SemanticCase>(),seenCursors=new Set<string>();
 let cursor:string|null=null,asOf="",total=0,pages=0,consistent=true,more=false;
 for(let page=0;page<SEMANTIC_MAX_PAGES;page++){
  if(signal.aborted)throw Error("Odczyt anulowany.");
  const data=await read(cursor,signal);
  if(signal.aborted)throw Error("Odczyt anulowany.");
  if(!Array.isArray(data.cases)||data.cases.length>SEMANTIC_MAX_ITEMS||!Number.isSafeInteger(data.total)||data.total<0||typeof data.asOf!=="string"||!Number.isFinite(Date.parse(data.asOf))||typeof data.hasMore!=="boolean"||!(data.nextCursor===null||typeof data.nextCursor==="string"&&data.nextCursor.length>0&&data.nextCursor.length<=600))throw Error("Nieprawidłowa odpowiedź indeksu.");
  if(page===0){asOf=data.asOf;total=data.total;}else if(data.asOf!==asOf||data.total!==total)consistent=false;
  if(data.asOf!==asOf)throw Error("Indeks zmienił migawkę. Wykonaj porównanie ponownie.");
  for(const item of data.cases){
   if(!item||typeof item.id!=="string"||!item.id||item.id.length>200||typeof item.title!=="string"||!item.title.trim()||!(item.search_reason==null||typeof item.search_reason==="string"))throw Error("Nieprawidłowy rekord indeksu.");
   if(candidates.has(item.id)){consistent=false;continue;}
   candidates.set(item.id,{id:item.id,title:item.title,search_reason:item.search_reason});
  }
  pages++;onProgress(candidates.size,total);
  more=data.hasMore||data.nextCursor!==null;
  if(!more)break;
  if(!data.nextCursor||seenCursors.has(data.nextCursor)||!data.cases.length)throw Error("Nie można kontynuować stron indeksu. Spróbuj ponownie.");
  seenCursors.add(data.nextCursor);cursor=data.nextCursor;
 }
 return {cases:[...candidates.values()],total,pages,asOf,complete:consistent&&!more&&candidates.size===total};
}
