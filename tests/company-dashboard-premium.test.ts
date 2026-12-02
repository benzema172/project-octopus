import { describe, expect, it } from "vitest";
import { dashboardMetric, groupDashboardActions, filterDashboardActions, parseDashboardActionFilter } from "../lib/company/dashboard-overview";
import type { CompanyActionItem } from "../lib/data/company-action-center";

function item(id: string, overrides: Partial<CompanyActionItem> = {}): CompanyActionItem {
  return { itemKey: id, domain: "finance", severity: "warning", priority: 50, title: "Business Inbox wymaga interwencji", detail: null, projectId: null, entityType: "invoice", entityId: id, href: "/invoices/" + id, dueAt: null, amount: null, createdAt: "2026-10-30", ...overrides };
}
describe("premium company dashboard", () => {
  it("groups repeated alerts, preserves every item and puts critical groups first", () => {
    const rows = [item("a"), item("b"), item("c", { domain: "warehouse", severity: "critical", priority: 20 })];
    const groups = groupDashboardActions(rows);
    expect(groups).toHaveLength(2);
    expect(groups[0].items[0].itemKey).toBe("c");
    expect(groups[1].items.map((row) => row.href)).toEqual(["/invoices/a", "/invoices/b"]);
    expect(rows[0].itemKey).toBe("a");
  });
  it("keeps different entity types separate", () => {
    expect(groupDashboardActions([item("a"), item("b", { entityType: "payment" })])).toHaveLength(2);
  });
  it("distinguishes missing data from actual zero", () => {
    expect(dashboardMetric(null, "value")).toBeNull();
    expect(dashboardMetric({ value: null }, "value")).toBeNull();
    expect(dashboardMetric({ value: "bad" }, "value")).toBeNull();
    expect(dashboardMetric({ value: 0 }, "value")).toBe(0);
    expect(dashboardMetric({ value: "12.5" }, "value")).toBe(12.5);
  });
});

describe("dashboard KPI navigation", () => {
  it("uses the same filter for a KPI count and its detail list", () => {
    const rows = [item("past", { dueAt: "2026-12-01" }), item("today", { dueAt: "2026-12-02" }), item("future", { dueAt: "2026-12-03", severity: "critical" }), item("none"), item("invalid", { dueAt: "bad date" })];
    expect(filterDashboardActions(rows, "all", "2026-12-02")).toHaveLength(5);
    expect(filterDashboardActions(rows, "overdue", "2026-12-02").map(row => row.itemKey)).toEqual(["past"]);
    expect(filterDashboardActions(rows, "critical", "2026-12-02").map(row => row.itemKey)).toEqual(["future"]);
    expect(filterDashboardActions(rows, "overview", "2026-12-02")).toEqual(rows);
  });
  it("accepts only supported deep-link filters", () => {
    expect(parseDashboardActionFilter("overdue")).toBe("overdue");
    expect(parseDashboardActionFilter("all")).toBe("all");
    expect(parseDashboardActionFilter("critical")).toBe("critical");
    expect(parseDashboardActionFilter(undefined)).toBe("overview");
    expect(parseDashboardActionFilter(["all", "critical"])).toBe("overview");
    expect(parseDashboardActionFilter("invalid")).toBe("overview");
  });
});
