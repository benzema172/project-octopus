import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (path: string) => readFileSync(path, "utf8");

describe("Backend integrity audit 2026-12-02", () => {
  it("limits payroll cost fields to HR approval or Finance read", () => {
    const route = read("app/api/company/hr/timesheet-range/route.ts");
    expect(route).toContain("const canViewPayroll = canHrApprove || canFinanceRead");
    expect(route).toContain('.select(canViewPayroll ? baseColumns + ",hourly_cost_snapshot,labor_cost_snapshot,cost_snapshot_at" : baseColumns');
    expect(route.match(/const baseColumns = "[^"]+"/)?.[0]).not.toContain("cost_snapshot");
    expect(route).toContain('.order("id", { ascending: false })');
  });
  it("reads full individual reports with workspace scoped records and uses the same snapshot for printing", () => {
    const route = read("app/api/company/hr/operational-range/route.ts");
    expect(route).toContain('db.from("employees").select("id").eq("workspace_id", workspace.id).eq("id", employeeId)');
    expect(route).toContain("const maxDays = employeeId ? 3660 : 63");
    expect(route.match(/query.eq\("employee_id", employeeId\)/g)).toHaveLength(3);
    const attendance = read("components/company/hr/hr-attendance-list-500.tsx");
    expect(attendance).toContain("const reportRows = currentReport.rows");
    expect(attendance).toContain("renderPeriodReport(printEmployee, printTarget, true)");
    expect(attendance).toContain('statusKind: "planned"');
    expect(attendance).not.toContain('fetch("/api/company/hr/day-status');
  });
  it("rejects stale range responses and fetches every page in non-history mode", () => {
    const time = read("components/company/hr/hr-time-records-400.tsx");
    expect(time).toContain("requestId !== rangeRequest.current");
    expect(time).toContain('params.set("offset", String(page * 500))');
    expect(time).toContain("!result.hasMore");
    expect(time).toContain("requestId === statusRequest.current");
  });
  it("derives retry response from recorded pipeline stages and handles package results", () => {
    expect(read("lib/documents/pipeline-outcome.ts")).toContain('requiresReview: records.some(item => item.status === "review")');
    const retry = read("app/api/brain/retry/route.ts");
    expect(retry).toContain("const requiresReview = outcome.requiresReview");
    expect(retry).toContain("!routeOk || outcome.requiresReview");
    expect(retry).toContain('if ("package" in analysis)');
    expect(retry).toContain('!["finance", "accounting", "reconciliation"].includes(body.stage)');
  });
});
