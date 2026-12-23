import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {extractPlanPdf} from "@/lib/tenders/plan-pdf";
import {readTenderUpload,TenderIntakeError} from "@/lib/tenders/document-intake";
export const runtime="nodejs";
export const maxDuration=30;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){try{
 const u=await getRequestUser(request);if(!u)return reply({error:"Brak aktywnej sesji."},401);
 const url=new URL(request.url),workspaceId=url.searchParams.get("workspaceId")??"",origin=request.headers.get("origin");
 if(origin&&origin!==url.origin)return reply({error:"Niedozwolone źródło żądania."},403);
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId)||!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"read"}))return reply({error:"Brak dostępu."},403);
 return reply(await extractPlanPdf(await readTenderUpload(request)));
 }catch(e){return reply({error:e instanceof TenderIntakeError?e.message:"Nie udało się bezpiecznie odczytać tabeli BZP. Sprawdź format, wielkość i liczbę stron lub użyj ręcznego importu."},400);}}
