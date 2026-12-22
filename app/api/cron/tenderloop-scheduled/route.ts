import { getOptionalEnv } from "@/lib/env";
import { tenderDailyCron } from "@/lib/tenders/cron";

export const runtime = "nodejs";
export const maxDuration = 150;
// Independent scheduler, scoped credential and a daily idempotency key. The
// scheduler owns the Warsaw clock check; an authenticated same-day catch-up
// is allowed without granting access to the other Octopus workers.
export function POST(request: Request) {
  return tenderDailyCron(request, getOptionalEnv("TENDERLOOP_CRON_SECRET"), { signed: true });
}
