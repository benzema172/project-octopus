import "server-only";
import {captureOpenNexusHour,type CaptureRpc,type CaptureClaim} from "./open-nexus-capture";
import type {createServiceSupabaseClient} from "@/lib/supabase/service";
type Db=ReturnType<typeof createServiceSupabaseClient>;
const STATUS=new Set(["running","ok","partial","error","cancelled"]),FINISH=new Set(["finished","duplicate","abandoned","not_claimed","cancelled"]);
function row(value:unknown):Record<string,unknown>{if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Nieprawidłowy wynik CSV");return value as Record<string,unknown>;}
/** Called only after a real daily run claim. Database revalidates workspace,
 * saved opt-in, actual run and Warsaw window, and serializes hourly GET globally.
 * No global collector activation, no retry and no workspace data sent to provider.
 */
export async function captureDailyOpenNexus(db:Db,workspaceId:string,runId:string,fetchImpl?:typeof fetch){
 try{
  const rpc:CaptureRpc={claim:async()=>{
    const r=await db.rpc("claim_tender_open_nexus_daily",{p_workspace:workspaceId,p_run:runId});if(r.error)throw r.error;
    const c=row(r.data);
    if(c.state==="disabled")return {state:"disabled"};
    if(c.state==="duplicate"&&typeof c.status==="string"&&STATUS.has(c.status))return {state:"duplicate",status:c.status};
    if(c.state!=="claimed"||typeof c.windowStart!=="string"||typeof c.windowEnd!=="string"||typeof c.now!=="string"||typeof c.token!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(c.token))throw new Error("Nieprawidłowa rezerwacja CSV");
    return {state:"claimed",windowStart:c.windowStart,windowEnd:c.windowEnd,now:c.now,token:c.token,previousWindowStart:typeof c.previousWindowStart==="string"?c.previousWindowStart:null} as CaptureClaim;
   },finish:async(p)=>{
    const r=await db.rpc("finish_tender_open_nexus_hour",p);if(r.error)throw r.error;
    const c=row(r.data);
    if(typeof c.state!=="string"||!FINISH.has(c.state))throw new Error("Nieprawidłowy zapis CSV");
    return {state:c.state as Awaited<ReturnType<CaptureRpc["finish"]>>["state"],...(typeof c.status==="string"&&STATUS.has(c.status)&&{status:c.status}),...(c.state==="finished"&&typeof c.accepted==="number"&&Number.isInteger(c.accepted)&&c.accepted>=0&&c.accepted<=2000&&{accepted:c.accepted})};
   }};
  const result=await captureOpenNexusHour(rpc,{authorized:true,fetchImpl});
  return {state:result.state,...("status" in result&&typeof result.status==="string"&&{status:result.status}),...("accepted" in result&&typeof result.accepted==="number"&&{accepted:result.accepted})};
 }catch{return {state:"error" as const};}
}
