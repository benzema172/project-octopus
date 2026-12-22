import { getOptionalEnv } from "@/lib/env";
import { tenderDailyCron } from "@/lib/tenders/cron";
import { isBzpProvince } from "@/lib/tenders/bzp-regions";
import { NextResponse } from "next/server";
export const runtime="nodejs";
export const maxDuration=150;
// Separate authenticated regional scope; the province and workspace are both bound by HMAC.
export function POST(request:Request){
  const params=new URL(request.url).searchParams;
  const workspaceId=params.get("workspaceId"),province=params.get("province");
  if(!workspaceId||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId)||!isBzpProvince(province))return NextResponse.json({error:"Brak uprawnień do automatyzacji."},{status:401,headers:{"Cache-Control":"no-store"}});
  return tenderDailyCron(request,getOptionalEnv("TENDERLOOP_CRON_SECRET"),{signed:true,repairWorkspace:workspaceId,regionalProvince:province});
}
