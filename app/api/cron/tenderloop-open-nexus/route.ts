import {getOptionalEnv} from "@/lib/env";
import {openNexusCaptureCron} from "@/lib/tenders/open-nexus-cron";
export const runtime="nodejs";
export const maxDuration=60;
export const dynamic="force-dynamic";
// Isolated signed dispatch; DB requires an active opted-in workspace. No caller-supplied scope.
export function POST(request:Request){return openNexusCaptureCron(request,getOptionalEnv("TENDERLOOP_CRON_SECRET"));}
