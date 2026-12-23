import {extractTenderFile,MAX_TENDER_INTAKE_BYTES,TenderIntakeError} from "./document-intake";
type NoticeCase={source?:unknown;external_id?:unknown;source_url?:unknown};
const canonical=/^https:\/\/ezamowienia\.gov\.pl\/mo-client-board\/bzp\/notice-details\/id\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const original=/^(\d{4}\/BZP \d{8})\/01$/;
export async function previewOfficialNotice(tender:NoticeCase,fetcher:typeof fetch=fetch){
 const id=typeof tender.source_url==="string"?canonical.exec(tender.source_url)?.[1]:null;
 const base=typeof tender.external_id==="string"?original.exec(tender.external_id)?.[1]:null;
 if(tender.source!=="bzp"||!id||!base)throw new TenderIntakeError("Brak dokładnego identyfikatora oryginalnego ogłoszenia BZP. Użyj lokalnego importu pliku.");
 const source_url=`https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetNoticePdfById?noticeId=${id.toLowerCase()}`;
 const signal=AbortSignal.timeout(10000);
 const response=await fetcher(source_url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{Accept:"application/pdf"},signal});
 const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
 const length=response.headers.get("content-length");
 if(!response.ok||response.redirected||mime!=="application/pdf"||!response.body||(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_TENDER_INTAKE_BYTES))){await response.body?.cancel();throw new TenderIntakeError("Oficjalny plik PDF niedostępny, niepoprawny typ lub przekroczony limit 2 MB. Nie ponawiam pobrania.");}
 const reader=response.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_TENDER_INTAKE_BYTES){await reader.cancel();throw new TenderIntakeError("Oficjalny PDF przekracza 2 MB.");}parts.push(value);}}finally{reader.releaseLock();}
 const result=await extractTenderFile(`Ogłoszenie BZP ${base.replace("/BZP ","-")}-01.pdf`,Buffer.concat(parts,total));
 // The public file is independently checked against the stored notice number and version, never by title similarity.
 const normalized=result.text.split(/\[Strona 2\]/)[0].replace(/\s+/gu," ");
 const escaped=base.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 const exact=new RegExp(`(?:^| )${escaped}/01(?= |$)`,'u').test(normalized)||new RegExp(`(?:Ogłoszenie nr|Numer ogłoszenia)[: ]+${escaped}(?![0-9])(?:/01(?![0-9])|(?= |$))`,'iu').test(normalized);
 const version=new RegExp(`${escaped}/01(?![0-9])`,'u').test(normalized)||/Wersja ogłoszenia\s*:\s*01(?![0-9])/iu.test(normalized);
 if(!exact||!version)throw new TenderIntakeError("Nie potwierdzono numeru i wersji /01 w treści PDF. Nie zapisano dokumentu; sprawdź źródło ręcznie.");
 return {...result,source_url};
}
