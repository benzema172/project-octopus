import { getOptionalEnv } from "@/lib/env";
import { tenderDailyCron } from "@/lib/tenders/cron";
import { NextResponse } from "next/server";
export const runtime="nodejs";
export const maxDuration=150;
// Separate signed namespace and one claim per Warsaw day/workspace, so
// post-deployment repair never reruns a daily claim or touches other tenants.
export function POST(request:Request){
  const workspaceId=new URL(request.url).searchParams.get("workspaceId");
  if(!workspaceId||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId))return NextResponse.json({error:"Brak uprawnień do automatyzacji."},{status:401,headers:{"Cache-Control":"no-store"}});
  return tenderDailyCron(request,getOptionalEnv("TENDERLOOP_CRON_SECRET"),{signed:true,repairWorkspace:workspaceId});
}
