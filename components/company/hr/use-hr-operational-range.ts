"use client";
import { useEffect, useState } from "react";

type Row = Record<string, unknown>;
export type OperationalDayStatus = { id: string; employee_id: string; work_date: string; status: string; source?: string };
type OperationalRange = { timesheets: Row[]; leaves: Row[]; assignments: Row[]; dayStatuses: OperationalDayStatus[] };
type Result = { key: string; data: OperationalRange | null; error: string | null };

export function useHrOperationalRange(workspaceId: string, from: string, to: string, revision: number) {
  const key = [workspaceId, from, to, revision].join("|");
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ workspaceId, from, to });
    fetch("/api/company/hr/operational-range?" + params, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Błąd odczytu ewidencji");
        if (!Array.isArray(payload.timesheets) || !Array.isArray(payload.leaves) || !Array.isArray(payload.assignments) || !Array.isArray(payload.dayStatuses)) throw new Error("Niepełna odpowiedź ewidencji");
        if (!controller.signal.aborted) setResult({ key, data: payload as OperationalRange, error: null });
      })
      .catch((reason) => { if (!controller.signal.aborted) setResult({ key, data: null, error: reason instanceof Error ? reason.message : "Błąd odczytu ewidencji" }); });
    return () => controller.abort();
  }, [key, workspaceId, from, to]);
  const current = result?.key === key ? result : null;
  return { rangeData: current?.data ?? null, error: current?.error ?? null, loading: current === null };
}
