import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { hasDomainAccess } from "@/lib/authorization";
import { getWorkspaceForUser } from "@/lib/data/workspace";
import { isIsoDate } from "@/lib/hr/validation";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
type Row = Record<string, unknown>;

// Use stable ID ordering and fail explicitly rather than showing a truncated result as absence.
async function readAll(load: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows: Row[] = [];
  const pageSize = 500;
  for (let offset = 0; offset < 25_000; offset += pageSize) {
    const { data, error } = await load(offset, offset + pageSize - 1);
    if (error || !Array.isArray(data)) throw new Error(error?.message ?? "Nieprawidłowa odpowiedź bazy");
    rows.push(...data as Row[]);
    if (data.length < pageSize) return rows;
  }
  throw new Error("Zbyt dużo danych w wybranym okresie. Wybierz krótszy zakres.");
}
export async function GET(request: Request) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Brak aktywnej sesji." }, { status: 401 });
  const url = new URL(request.url);
  const workspaceId = url.searchParams.get("workspaceId") ?? "";
  const employeeId = url.searchParams.get("employeeId")?.trim() ?? "";
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  const maxDays = employeeId ? 3660 : 63;
  if (!workspaceId || !isIsoDate(from) || !isIsoDate(to) || from > to || Date.parse(to) - Date.parse(from) > (maxDays - 1) * 86_400_000) {
    return NextResponse.json({ error: `Podaj zakres od-do (maksymalnie ${maxDays} dni).` }, { status: 400 });
  }
  const workspace = await getWorkspaceForUser(user, workspaceId);
  if (!workspace || !await hasDomainAccess({ workspaceId: workspace.id, userId: user.id, domain: "hr", level: "read" })) {
    return NextResponse.json({ error: "Brak dostępu do modułu Kadry." }, { status: 403 });
  }
  const db = createServiceSupabaseClient();
  try {
    if (employeeId) {
      const { data: employee, error } = await db.from("employees").select("id").eq("workspace_id", workspace.id).eq("id", employeeId).maybeSingle();
      if (error || !employee) return NextResponse.json({ error: "Pracownik nie należy do aktywnej firmy." }, { status: 404 });
    }
    const [timesheets, leaves, assignments, dayStatuses] = await Promise.all([
      readAll((a, b) => { const query = db.from("timesheets").select("id,employee_id,project_id,team_id,work_date,hours,overtime_hours,status,source,created_at").eq("workspace_id", workspace.id).gte("work_date", from).lte("work_date", to); return (employeeId ? query.eq("employee_id", employeeId) : query).order("id").range(a, b); }),
      readAll((a, b) => { const query = db.from("leave_requests").select("id,employee_id,leave_type,date_from,date_to,days,status").eq("workspace_id", workspace.id).eq("status", "approved").gte("date_to", from).lte("date_from", to); return (employeeId ? query.eq("employee_id", employeeId) : query).order("id").range(a, b); }),
      employeeId ? Promise.resolve([]) : readAll((a, b) => db.from("assignments").select("id,employee_id,project_id,source_team_id,date_from,date_to,allocation_percent").eq("workspace_id", workspace.id).lte("date_from", to).or("date_to.is.null,date_to.gte." + from).order("id").range(a, b)),
      readAll((a, b) => { const query = db.from("hr_day_statuses").select("id,employee_id,work_date,status,source").eq("workspace_id", workspace.id).gte("work_date", from).lte("work_date", to); return (employeeId ? query.eq("employee_id", employeeId) : query).order("id").range(a, b); })
    ]);
    return NextResponse.json({ timesheets, leaves, assignments, dayStatuses }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("HR operational range failed", error);
    return NextResponse.json({ error: "Nie udało się odczytać pełnej ewidencji wybranego okresu." }, { status: 500 });
  }
}
