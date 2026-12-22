import { getOptionalEnv } from "@/lib/env";
import { tenderDailyCron } from "@/lib/tenders/cron";
import { isBzpProvince,isRegionalWindow } from "@/lib/tenders/bzp-regions";
import { NextResponse } from "next/server";
export const runtime="nodejs";
export const maxDuration=150;
// Legacy omitted window uses the v1 signature; explicit windows use v2 bound to province, workspace and window.
export function POST(request:Request){
  const params=new URL(request.url).searchParams;
  const workspaceId=params.get("workspaceId"),province=params.get("province"),window=params.get("window");
  if(!workspaceId||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId)||!isBzpProvince(province)||params.getAll("window").length>1||params.getAll("province").length>1||params.getAll("workspaceId").length>1||(window!==null&&!isRegionalWindow(window)))return NextResponse.json({error:"Brak uprawnień do automatyzacji."},{status:401,headers:{"Cache-Control":"no-store"}});
  return tenderDailyCron(request,getOptionalEnv("TENDERLOOP_CRON_SECRET"),{signed:true,repairWorkspace:workspaceId,regionalProvince:province,...(isRegionalWindow(window)&&{regionalWindow:window})});
}
