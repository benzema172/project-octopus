import {createHash} from "node:crypto";
import {NextResponse} from "next/server";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {publicReadResult,publicObject} from "../../../../lib/tenders/public-access";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const reply=(body:unknown,status=200,extra:Record<string,string>={})=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",...extra}});
const denied=()=>reply({error:"Unauthorized"},401,{"WWW-Authenticate":'Bearer realm="TenderLoop public notices"'});
export async function GET(req:Request){
 // Token only in the Authorization header. No arbitrary search, ID, tenant or
 // query parameter. No cookie fallback, CORS or private application API.
 if(new URL(req.url).search||req.headers.has("origin"))return denied();
 const token=/^Bearer (tlp_[A-Za-z0-9_-]{43})$/.exec(req.headers.get("authorization")??"")?.[1];
 if(!token)return denied();
 try{
  const {data,error}=await createServiceSupabaseClient().rpc("read_tender_public_token",{p_hash:createHash("sha256").update(token).digest("hex")});
  if(error)return reply({error:"Unavailable"},503);
  if(publicObject(data)&&data.state==="limit")return reply({error:"Read limit reached"},429,{"Retry-After":"60"});
  const result=publicReadResult(data);
  return result?reply({schema:"tender-public-v1",...result}):denied();
 }catch{return reply({error:"Unavailable"},503);}
}
const method=()=>reply({error:"Method not allowed"},405,{Allow:"GET"});
export const POST=method,PUT=method,PATCH=method,DELETE=method,OPTIONS=method,HEAD=method;
