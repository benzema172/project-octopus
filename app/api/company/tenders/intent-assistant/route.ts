import type {InferenceReceipt} from "../../../../../lib/tenders/inference-budget";
import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {hasDomainAccess} from "@/lib/authorization";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {localIntent} from "@/lib/tenders/intent-assistant";
import {intentAiAvailable,suggestTradeConcepts} from "@/lib/tenders/intent-assistant-provider";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request:Request){try{
 const u=await getRequestUser(request);if(!u)return reply({error:"Brak sesji."},401);
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone pochodzenie."},403);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const reader=request.body?.getReader();if(!reader)return reply({error:"Brak danych."},400);
 const decoder=new TextDecoder();let raw="",total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>2048){await reader.cancel();return reply({error:"Przekroczono limit."},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 let body;try{body=JSON.parse(raw);}catch{return reply({error:"Niepoprawny JSON."},400);}
 if(!body||typeof body.workspaceId!=="string"||!uuid.test(body.workspaceId)||typeof body.query!=="string"||!body.query.trim()||body.query.length>100||body.consent!==true)return reply({error:"Wymagane zapytanie do 100 znaków i zgoda."},400);
 if(!await getWorkspaceRoleForUser(u,body.workspaceId)||!await hasDomainAccess({workspaceId:body.workspaceId,userId:u.id,domain:"investments",level:"write"}))return reply({error:"Brak dostępu."},403);
 const local=localIntent(body.query);
 let receipt:InferenceReceipt|undefined;
 const ai=intentAiAvailable()&&!local.uncertain?await suggestTradeConcepts(body.query,request.signal,r=>receipt=r):null;
 return reply({concepts:ai??local.concepts,mode:ai===null?"local":"ai",uncertain:local.uncertain,receipt});
 }catch{return reply({error:"Nie udało się odczytać intencji."},500);}}
