import type {InferenceReceipt} from "../../../../../lib/tenders/inference-budget";
import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {hasDomainAccess} from "@/lib/authorization";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {CHAT_DOCUMENT_LIMIT,CHAT_QUESTION_LIMIT,searchDocumentExcerpts} from "@/lib/tenders/document-chat";
import {documentChatAiAvailable,selectChatEvidence} from "@/lib/tenders/document-chat-provider";
import {questionDraftingAvailable,type TenderStatus} from "@/lib/tenders/policy";
export const runtime="nodejs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
async function boundedBody(request:Request){
  const reader=request.body?.getReader();if(!reader)return "";
  const decoder=new TextDecoder();let total=0,text="";
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4096){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}finally{reader.releaseLock();}
}
export async function POST(request:Request){
  try{
    const user=await getRequestUser(request);if(!user)return reply({error:"Brak aktywnej sesji."},401);
    const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone pochodzenie żądania."},403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
    const length=request.headers.get("content-length");if(length&&Number(length)>4096)return reply({error:"Żądanie jest zbyt duże."},413);
    const raw=await boundedBody(request);if(raw===null)return reply({error:"Żądanie jest zbyt duże."},413);
    let b;try{b=JSON.parse(raw);}catch{return reply({error:"Nieprawidłowe dane."},400);}
    if(!b||typeof b!=="object"||Array.isArray(b)||typeof b.workspaceId!=="string"||!uuid.test(b.workspaceId)||typeof b.tenderId!=="string"||!uuid.test(b.tenderId)||typeof b.question!=="string"||!b.question.trim()||b.question.trim().length>CHAT_QUESTION_LIMIT)return reply({error:"Podaj poprawne identyfikatory i pytanie do 500 znaków."},400);
    const {workspaceId,tenderId}=b, question=b.question.trim(), wantsAi=b.useAi===true;
    if(!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"read"}))return reply({error:"Brak dostępu do modułu Przetargi."},403);
    const db=createServiceSupabaseClient();
    const tender=await db.from("tender_cases").select("id,status").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
    if(tender.error)throw tender.error;if(!tender.data)return reply({error:"Nie znaleziono przetargu w tej firmie."},404);
    const docs=await db.from("tender_documents").select("id,title,source_url,content_excerpt,version").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).limit(CHAT_DOCUMENT_LIMIT+1);
    if(docs.error)throw docs.error;
    const result=searchDocumentExcerpts(question,docs.data??[]);
    const available=documentChatAiAvailable()&&questionDraftingAvailable(tender.data.status as TenderStatus);
    const canAi=wantsAi&&available&&await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"write"});
    let receipt:InferenceReceipt|undefined;
    if(canAi&&result.citations.length){const selected=await selectChatEvidence(question,result.citations,request.signal,r=>receipt=r);if(selected!==null)return reply({...result,citations:selected,mode:"ai-evidence",available,receipt});}
    return reply({...result,mode:"search",available,aiUnavailable:wantsAi,receipt});
  }catch{return reply({error:"Nie udało się odczytać dokumentów."},500);}
}
