import { getOptionalEnv } from "@/lib/env";
import { tenderDailyCron } from "@/lib/tenders/cron";

export const runtime = "nodejs";
export const maxDuration = 150;
export function GET(request: Request) {
  return tenderDailyCron(request, getOptionalEnv("CRON_SECRET"));
}
