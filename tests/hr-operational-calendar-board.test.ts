import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hrCalendarDates, moveHrCalendar, groupHrBoard, matchesHrEmployee } from "../lib/hr/operational-calendar";

describe("HR operational calendar and board", () => {
  it("supports day, Monday-based week, 11-day centered window and month across year boundaries", () => {
    expect(hrCalendarDates("2026-12-02", "day")).toEqual(["2026-12-02"]);
    expect(hrCalendarDates("2026-12-02", "week")).toEqual(["2026-11-30","2026-12-01","2026-12-02","2026-12-03","2026-12-04","2026-12-05","2026-12-06"]);
    const eleven = hrCalendarDates("2027-01-01", "eleven");
    expect(eleven).toHaveLength(11);
    expect(eleven[0]).toBe("2026-12-27");
    expect(eleven[10]).toBe("2027-01-06");
    expect(hrCalendarDates("2026-12-02", "month")).toHaveLength(42);
    expect(moveHrCalendar("2026-12-31","month",1)).toBe("2027-01-01");
    expect(moveHrCalendar("2026-12-02","eleven",-1)).toBe("2026-11-21");
  });
  it("groups each worker once and supports Polish search", () => {
    expect(groupHrBoard([{group:"A",id:1},{group:"B",id:2},{group:"A",id:3}], row => row.group).map(([key,rows]) => [key, rows.map(row => row.id)])).toEqual([["A",[1,3]],["B",[2]]]);
    expect(matchesHrEmployee("Łukasz Żółć", "lukasz zolc")).toBe(true);
    expect(matchesHrEmployee("Jan", "anna")).toBe(false);
  });
  it("uses a permission-checked, paginated read-only range with no payroll fields", () => {
    const route = readFileSync("app/api/company/hr/operational-range/route.ts","utf8");
    expect(route).toContain('domain: "hr", level: "read"');
    expect(route).toContain('.eq("workspace_id", workspace.id)');
    expect(route).toContain(".range(a, b)");
    expect(route).not.toContain("labor_cost_snapshot");
    expect(route).not.toContain("export async function POST");
    const calendar = readFileSync("components/company/hr/hr-dashboard-calendar-159.tsx","utf8");
    const attendance = readFileSync("components/company/hr/hr-attendance-list-500.tsx","utf8");
    expect(calendar).toContain("useHrOperationalRange");
    expect(calendar).toContain("onChanged={reload}");
    expect(attendance).toContain("useHrOperationalRange");
    expect(attendance).toContain("Obecności zespołu");
  });
});
