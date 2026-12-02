import type { CompanyActionItem } from "@/lib/data/company-action-center";

export type DashboardSummary = Record<string, unknown>;

// Missing and invalid data are not zeros.
export function dashboardMetric(summary: DashboardSummary | null, key: string): number | null {
  const raw = summary?.[key];
  if (typeof raw !== "number" && (typeof raw !== "string" || raw.trim() === "")) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function groupDashboardActions(items: CompanyActionItem[]) {
  const groups = new Map<string, { key: string; items: CompanyActionItem[] }>();
  const ordered = [...items].sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical") || b.priority - a.priority);
  for (const item of ordered) {
    // Separate domains and entity types, retain all original links and identifiers.
    const key = JSON.stringify([item.domain, item.entityType, item.title]);
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    else groups.set(key, { key, items: [item] });
  }
  return [...groups.values()];
}

export type DashboardActionFilter = "overview" | "all" | "overdue" | "critical";

export function parseDashboardActionFilter(value: string | string[] | undefined): DashboardActionFilter {
  return value === "all" || value === "overdue" || value === "critical" ? value : "overview";
}

export function filterDashboardActions(items: CompanyActionItem[], filter: DashboardActionFilter, referenceDate: string): CompanyActionItem[] {
  if (filter === "critical") return items.filter((item) => item.severity === "critical");
  if (filter === "overdue") return items.filter((item) => Boolean(item.dueAt && Number.isFinite(Date.parse(item.dueAt)) && item.dueAt.slice(0, 10) < referenceDate));
  return items;
}
