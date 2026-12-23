import {extractPlanPdf} from "./plan-pdf";
import {importPlanRadar,type PlanOpportunity} from "./plan-radar";
const exact=/^(\d{4}\/BZP \d{8})\/(0[1-9]|[1-9]\d)\/P$/;
const maxBytes=2*1024*1024;
export class OfficialPlanError extends Error{constructor(message:string,readonly status=400){super(message);}}
export async function previewOfficialPlan(history:PlanOpportunity[],ref:string,fetcher:typeof fetch=fetch,discovered=false){
 const m=exact.exec(ref);
 if(!m)throw new OfficialPlanError("Wpisz dokładny, wcześniej ustalony numer oficjalnej wersji BZP, nie adres URL.");
 const family=history.filter(r=>r.family===m[1]);
 if(!family.length&&!discovered)throw new OfficialPlanError("Rodzina planu nie jest zapisana w portfelu tej firmy.",404);
 const years=new Set(family.map(r=>r.planYear)),latest=Math.max(0,...family.map(r=>r.version));
 if((family.length>0&&years.size!==1)||Number(m[2])<=latest)throw new OfficialPlanError("Sprzeczny rok planu lub wersja nie jest nowsza od zapisanej.",409);
 const source="https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?"+new URLSearchParams({bzpNoticeNumber:ref});
 const signal=AbortSignal.timeout(10000);
 const response=await fetcher(source,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{Accept:"application/pdf"},signal});
 if(response.status===404){await response.body?.cancel();throw new OfficialPlanError("Podana wersja jest niedostępna. To nie potwierdza braku nowszych wersji.",404);}
 const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase(),length=response.headers.get("content-length");
 if(!response.ok||response.redirected||mime!=="application/pdf"||!response.body||(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes))){
  await response.body?.cancel();throw new OfficialPlanError("Oficjalny plik PDF niedostępny, niewłaściwy typ lub przekroczony limit 2 MB. Nie ponawiam pobrania.",502);
 }
 const reader=response.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{for(;;){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>maxBytes){await reader.cancel();throw new OfficialPlanError("Oficjalny PDF przekracza 2 MB.",413);}parts.push(value);}}finally{reader.releaseLock();}
 const parsed=await extractPlanPdf(Buffer.concat(parts,total));
 if(parsed.ref!==ref||(family.length>0&&!years.has(parsed.planYear))||family.some(r=>r.publicationDate>parsed.publicationDate))
  throw new OfficialPlanError("Numer, rok lub data publikacji planu w PDF nie zgadza się z zapisaną rodziną. Nie zapisano pozycji.",409);
 const imported=importPlanRadar({...parsed,verified:true});
 if(imported.errors.length||imported.records.some(r=>r.family!==m[1]||r.version!==Number(m[2])))throw new OfficialPlanError("Nie potwierdzono pozycji dla wskazanej wersji planu.",409);
 return {...parsed,source,previousVersion:latest};
}
