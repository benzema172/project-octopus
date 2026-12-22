import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import { read } from "xlsx";
import { GET, POST } from "../app/api/company/tenders/route";
import { calculateEstimates } from "../lib/tenders/estimates";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getRequestUser: async () => ({ id: "30000000-0000-4000-8000-000000000001" }) }));
vi.mock("@/lib/authorization", () => ({ hasDomainAccess: async () => true }));
vi.mock("@/lib/data/workspace", () => ({ getWorkspaceRoleForUser: async () => "owner" }));
vi.mock("@/lib/supabase/service", () => ({ createServiceSupabaseClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/tenders/estimates", () => import("../lib/tenders/estimates"));
vi.mock("@/lib/tenders/policy", () => import("../lib/tenders/policy"));
vi.mock("@/lib/tenders/estimate-workbook", () => import("../lib/tenders/estimate-workbook"));
vi.mock("@/lib/tenders/questions", () => ({ draftTenderQuestions: vi.fn() }));
vi.mock("@/lib/tenders/run-scan", () => ({ emptyScanSettings: vi.fn(), runTenderScan: vi.fn() }));

type Row = Record<string, unknown>;

/** Local-only PostgREST builder adapter; executes real SQL and constraints in PGlite.
 * This intentionally covers only the query methods used in the workflow, not HTTP/auth. */
class LocalQuery {
  columns = "*";
  predicates: string[] = [];
  orderBy: string[] = [];
  values: unknown[] = [];
  maximum = "";
  operation = "select";
  payload: Row = {};
  constructor(private db: PGlite, private table: string) {}
  bind(value: unknown) {
    this.values.push(typeof value === "object" && value !== null ? JSON.stringify(value) : value);
    return "$" + this.values.length;
  }
  select(columns: string) { this.columns = columns; return this; }
  eq(key: string, value: unknown) { this.predicates.push(key + "=" + this.bind(value)); return this; }
  gt(key: string, value: unknown) { this.predicates.push(key + ">" + this.bind(value)); return this; }
  in(key: string, values: unknown[]) {
    const field = key === "detail->>event_id" ? "(detail->>'event_id')" : key;
    this.predicates.push(field + " IN (" + values.map(value => this.bind(value)).join(",") + ")");
    return this;
  }
  order(key: string, options: { ascending: boolean }) { this.orderBy.push(key + (options.ascending ? " ASC" : " DESC")); return this; }
  limit(n: number) { this.maximum = " LIMIT " + n; return this; }
  insert(row: Row) { this.operation = "insert"; this.payload = row; return this; }
  update(row: Row) { this.operation = "update"; this.payload = row; return this; }
  async execute(single = false) {
    const where = this.predicates.length ? " WHERE " + this.predicates.join(" AND ") : "";
    const order = this.orderBy.length ? " ORDER BY " + this.orderBy.join(",") : "";
    let statement = "SELECT " + this.columns + " FROM public." + this.table + where + order + this.maximum;
    if (this.operation === "insert") {
      const pairs = Object.entries(this.payload);
      statement = "INSERT INTO public." + this.table + "(" + pairs.map(([key]) => key).join(",") + ") VALUES (" +
        pairs.map(([, value]) => this.bind(value)).join(",") + ") RETURNING " + this.columns;
    }
    if (this.operation === "update") {
      statement = "UPDATE public." + this.table + " SET " + Object.entries(this.payload).map(([key, value]) => key + "=" + this.bind(value)).join(",") +
        where + " RETURNING " + this.columns;
    }
    try {
      const result = await this.db.query(statement, this.values);
      return { data: single ? result.rows[0] ?? null : result.rows, error: null };
    } catch (error) { return { data: null, error }; }
  }
  maybeSingle() { return this.execute(true); }
  single() { return this.execute(true); }
  then(resolve: (result: unknown) => void, reject: (error: unknown) => void) { return this.execute().then(resolve, reject); }
}

const workspaceId = "10000000-0000-4000-8000-000000000001";
const endpoint = "https://tender.test/api/company/tenders";

test("local tender workflow: two decisions, three estimates, approved question, clarification, revision and export", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create table public.workspaces(id uuid primary key);
      create function public.set_updated_at() returns trigger language plpgsql
        as $$ begin new.updated_at := now(); return new; end $$;
    `);
    for (const file of ["20261221200000_tenderloop.sql", "20261221203000_tenderloop_estimate_revisions.sql"]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
    }
    await db.query("insert into public.workspaces values ($1)", [workspaceId]);
    await db.exec("set role service_role");
    mocks.from.mockImplementation((table: string) => new LocalQuery(db, table));
    let tenderId = "";
    async function post(action: string, payload: Row, status: number) {
      const response = await POST(new Request(endpoint, { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ workspaceId, tenderId, action, ...payload }) }));
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(status);
      return body;
    }
    function get(format = "") {
      return GET(new Request(endpoint + "?workspaceId=" + workspaceId + "&tenderId=" + tenderId + (format ? "&format=" + format : "")));
    }
    const created = await post("create", { tender: { title: "Syntetyczna sieć wodociągowa" } }, 201);
    tenderId = created.tender.id;
    await post("update", { patch: { status: "formal" } }, 200);
    await post("saveEstimate", { estimate: { rows: [] } }, 409);
    await post("update", { patch: { status: "detailed" } }, 200);
    await post("update", { patch: { status: "priced" } }, 409);
    const rows = [
      { id: "P1", label: "Rurociąg 10 m", source: "boq", applies_to: ["boq"], quantity: 10, reference: "Przedmiar 1" },
      { id: "D1", label: "Rurociąg 12 m", source: "design", applies_to: ["design", "full"], quantity: 12, reference: "Projekt S1" },
      { id: "U1", label: "Wynajem pompy", source: "added", applies_to: ["full"], quantity: 1, reference: "Założenie do potwierdzenia", equipment: 200 },
    ].map(row => ({ unit: "m", material: 100, labor_hours: 1, equipment: 0, transport: 0, disposal: 0, other: 0, ...row }));
    const first = { rows, labor_rate: 30, overhead: 0, profit: 0, revision: 0 };
    const saved = await post("saveEstimate", { estimate: first }, 201);
    expect(saved.revision).toBe(1);
    const question = await post("saveQuestion", { question: { title: "Długość sieci", body: "Prosimy potwierdzić długość sieci." } }, 201);
    const questionId = question.question.id;
    const approved = await post("approveQuestion", { questionId, version: 1 }, 200);
    expect(approved.sent).toBe(false);
    await post("recordQuestionSent", { questionId, version: 1, receipt: "Syntetyczne potwierdzenie" }, 200);
    await post("recordClarification", { clarification: { title: "Zmiana długości", excerpt: "15 m", impact: "Zwiększyć obmiar" } }, 201);
    let detail = await (await get()).json();
    expect(detail.pendingClarifications).toHaveLength(1);
    expect(detail.questions[0].status).toBe("sent");
    const eventId = detail.pendingClarifications[0].id;
    expect(detail.pendingClarifications[0].detail.baseline_revision).toBe(1);
    // Deliberately put the older revision and clarification at the same time.
    // JavaScript date parsing must never let a pre-existing estimate satisfy the gate.
    await db.query("update public.tender_events e set created_at=r.created_at from public.tender_estimate_revisions r where e.id=$1 and r.workspace_id=$2 and r.tender_id=$3 and r.revision=1", [eventId, workspaceId, tenderId]);
    await post("resolveClarification", { eventId, resolution: "Zmieniono obmiar", affectsEstimate: true, revision: 1 }, 409);
    await post("resolveClarification", { eventId, resolution: "Brak jawnej decyzji" }, 400);
    await post("update", { patch: { status: "priced" } }, 409);
    const second = { ...first, revision: 1, rows: rows.map(row => row.id === "D1" ? { ...row, quantity: 15 } : row) };
    expect((await post("saveEstimate", { estimate: second }, 201)).revision).toBe(2);
    await post("resolveClarification", { eventId, resolution: "Zmieniono obmiar", affectsEstimate: true, revision: 2 }, 200);
    await post("resolveClarification", { eventId, resolution: "Powtórzenie", affectsEstimate: true, revision: 2 }, 409);
    detail = await (await get()).json();
    expect(detail.pendingClarifications).toHaveLength(0);
    await post("update", { patch: { status: "priced" } }, 200);
    const cost = await (await get("estimate")).json();
    expect(cost.estimates.revision).toBe(2);
    expect(cost.previousEstimate.revision).toBe(1);
    expect(calculateEstimates(cost.estimates).variants.full.directCost).toBe(2280);
    expect(calculateEstimates(cost.previousEstimate).variants.full.directCost).toBe(1890);
    const response = await get("xlsx");
    expect(response.status).toBe(200);
    const book = read(await response.arrayBuffer(), { type: "array" });
    expect(book.Sheets.Podsumowanie.D3.v).toBe(2);
    expect(book.Sheets["Braki i zakres"]).toBeDefined();
  } finally { await db.close(); }
}, 30_000);
