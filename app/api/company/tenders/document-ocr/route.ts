import type {InferenceReceipt} from "../../../../../lib/tenders/inference-budget";
import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {readTenderUpload,TenderIntakeError} from "@/lib/tenders/document-intake";
import {ocrFilename,prepareTenderOcrPage,recognizeTenderOcrPage,tenderOcrAvailable} from "@/lib/tenders/document-ocr";
export const runtime="nodejs";
export const maxDuration=60;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){const started=Date.now();let receipt:InferenceReceipt|undefined;try{
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone pochodzenie żądania."},403);
 const p=new URL(request.url).searchParams,workspaceId=p.get("workspaceId")??"",tenderId=p.get("tenderId")??"";
 if(!uuid.test(workspaceId)||!uuid.test(tenderId))return reply({error:"Nieprawidłowy identyfikator."},400);
 const u=await getRequestUser(request);if(!u)return reply({error:"Brak aktywnej sesji."},401);
 if(!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"write"}))return reply({error:"Brak dostępu."},403);
 const {data,error}=await createServiceSupabaseClient().from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(error)return reply({error:"Nie udało się sprawdzić postępowania."},500);if(!data)return reply({error:"Nie znaleziono przetargu w tej firmie."},404);
 if(request.headers.get("x-tender-public-ocr")!=="confirmed")return reply({error:"Wymagane potwierdzenie publicznego dokumentu i zgody na przekazanie jednej strony do Gemini."},400);
 if(!tenderOcrAvailable())return reply({error:"OCR Gemini jest wyłączony lub niedostępny. Żadna strona nie została wysłana."},503);
 const name=ocrFilename(p.get("name")??""),page=p.get("page")??"";
 if(!/^([1-9]|1\d|20)$/.test(page))return reply({error:"Nieprawidłowy numer strony."},400);
 const prepared=await prepareTenderOcrPage(name,await readTenderUpload(request),Number(page));
 return reply(await recognizeTenderOcrPage(prepared,request.signal,r=>receipt=r,started));
 }catch(error){return reply({error:error instanceof TenderIntakeError?error.message:"Odczyt nie powiódł się. Nie zapisano żadnych danych.",receipt},receipt?.reason==="quota"?429:receipt?.reason==="timeout"?504:400);}}
