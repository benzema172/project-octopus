import "server-only";
import {createHmac,timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {captureOpenNexusHour,type CaptureClaim,type CaptureRpc} from "./open-nexus-capture";
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
const HOUR=3600000;
const statuses=new Set(["running","ok","partial","error","cancelled"]);
const finishStates=new Set(["finished","duplicate","abandoned","not_claimed","cancelled"]);
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Nieprawidłowa odpowiedź RPC");return value as Record<string,unknown>;};
export function validOpenNexusCaptureSignature(authorization:string|null,secret:string|undefined,now:Date):boolean{
 if(!secret)return false;
 const match=/^TenderLoop v1:(\d{10}):([a-f0-9]{64})$/.exec(authorization??"");if(!match)return false;
 const issued=Number(match[1]),elapsed=Math.floor(now.valueOf()/1000)-issued;
 // Same UTC hour prevents replay into a new idempotency window; tolerate at
 // most 30 seconds skew, no signature from daily/regional/repair namespaces.
 if(!Number.isFinite(elapsed)||elapsed< -30||elapsed>300||Math.floor(now.valueOf()/HOUR)!==Math.floor(issued*1000/HOUR))return false;
 const expected=createHmac("sha256",secret).update(`tenderloop:open-nexus:v1:${issued}`).digest();
 return timingSafeEqual(expected,Buffer.from(match[2],"hex"));
}
function validStatus(value:unknown):value is string{return typeof value==="string"&&statuses.has(value);}
async function emptyDispatchBody(request:Request){
 if(request.body===null)return true;
 // pg_net http_post sends an empty JSON object. Accept only that payload,
 // never caller-controlled scope/config, and bound bytes before parsing.
 const size=Number(request.headers.get("content-length"));if(size>128)return false;
 const reader=request.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let text="",bytes=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>128){await reader.cancel();return false;}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();return /^\s*\{\s*\}\s*$/.test(text);}
 catch{return false;}finally{reader.releaseLock();}
}
export async function openNexusCaptureCron(request:Request,secret:string|undefined,now=new Date()){
 if(request.method!=="POST")return json({state:"method_not_allowed"},405);
 if(!validOpenNexusCaptureSignature(request.headers.get("authorization"),secret,now))return json({state:"unauthorized"},401);
 // No query/form/body controls; only server-side config can enable capture.
 if(new URL(request.url).search||!await emptyDispatchBody(request))return json({state:"invalid_request"},400);
 const expectedStart=Math.floor(now.valueOf()/HOUR)*HOUR-HOUR;
 try{
  const db=createServiceSupabaseClient();
  const rpc:CaptureRpc={claim:async()=>{
    const {data,error}=await db.rpc("claim_tender_open_nexus_hour");if(error)throw new Error("Nie można zarezerwować okna");
    const row=object(data);
    if(row.state==="disabled")return {state:"disabled"};
    if(row.state==="duplicate"&&validStatus(row.status))return {state:"duplicate",status:row.status};
    if(row.state!=="claimed"||typeof row.windowStart!=="string"||Date.parse(row.windowStart)!==expectedStart||typeof row.windowEnd!=="string"||typeof row.now!=="string"||typeof row.token!=="string"||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(row.token))throw new Error("Nieprawidłowa lub nieaktualna rezerwacja");
    const claim:CaptureClaim={state:"claimed",windowStart:row.windowStart,windowEnd:row.windowEnd,now:row.now,token:row.token,previousWindowStart:typeof row.previousWindowStart==="string"?row.previousWindowStart:null};return claim;
  },finish:async(p)=>{
    const {data,error}=await db.rpc("finish_tender_open_nexus_hour",p);if(error)throw new Error("Nie można zapisać wyniku");
    const row=object(data);if(typeof row.state!=="string"||!finishStates.has(row.state))throw new Error("Nieprawidłowy wynik zapisu");
    const state=row.state as Awaited<ReturnType<CaptureRpc["finish"]>>["state"];
    if(state==="finished"&&(!validStatus(row.status)||typeof row.accepted!=="number"||!Number.isInteger(row.accepted)||row.accepted<0||row.accepted>2000))throw new Error("Nieprawidłowy licznik zapisu");
    return {state,...(validStatus(row.status)&&{status:row.status}),...(state==="finished"&&typeof row.accepted==="number"&&{accepted:row.accepted})};
  }};
  const result=await captureOpenNexusHour(rpc,{authorized:true});
  const status="status" in result&&validStatus(result.status)?result.status:undefined;
  const accepted="accepted" in result&&typeof result.accepted==="number"?result.accepted:undefined;
  // Deliberately reconstruct minimal response. Never emit RPC token, identifiers,
  // raw provider fields, SQL error messages or any tenant metadata.
  const http=result.state==="finished"?status==="ok"?200:status==="partial"?207:503:(result.state==="disabled"||result.state==="duplicate")?200:409;
  return json({state:result.state,...(status&&{status}),...(accepted!==undefined&&{accepted})},http);
 }catch{return json({state:"error"},503);}
}
