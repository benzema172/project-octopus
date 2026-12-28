import { beforeEach, describe, expect, it, vi } from "vitest";
import { read } from "xlsx";
import { GET, POST } from "../app/api/company/tenders/route";
import { runTenderScan } from "@/lib/tenders/run-scan";

const mock = vi.hoisted(() => ({
  user: vi.fn(),
  membership: vi.fn(),
  access: vi.fn(),
  service: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/tenders/market-comparison", () => import("../lib/tenders/market-comparison"));
vi.mock("@/lib/tenders/market-portfolio", () => import("../lib/tenders/market-portfolio"));
vi.mock("@/lib/tenders/preparation-tasks",()=>import("../lib/tenders/preparation-tasks"));
vi.mock("@/lib/tenders/buyer-history", () => import("../lib/tenders/buyer-history"));
vi.mock("@/lib/auth", () => ({ getRequestUser: mock.user }));
vi.mock("@/lib/authorization", () => ({ hasDomainAccess: mock.access }));
vi.mock("@/lib/data/workspace", () => ({ getWorkspaceRoleForUser: mock.membership }));
vi.mock("@/lib/supabase/service", () => ({ createServiceSupabaseClient: mock.service }));
vi.mock("@/lib/tenders/estimates", () => import("../lib/tenders/estimates"));
vi.mock("@/lib/tenders/rate-history", () => import("../lib/tenders/rate-history"));
vi.mock("@/lib/tenders/worksite-set", () => import("../lib/tenders/worksite-set"));
vi.mock("@/lib/tenders/policy", () => import("../lib/tenders/policy"));
vi.mock("@/lib/tenders/wagrowiec-source-scope", () => import("../lib/tenders/wagrowiec-source-scope"));
vi.mock("@/lib/tenders/offer-review", () => import("../lib/tenders/offer-review"));
vi.mock("@/lib/tenders/industries", () => import("../lib/tenders/industries"));
vi.mock("@/lib/tenders/tender-agenda", () => import("../lib/tenders/tender-agenda"));
vi.mock("@/lib/tenders/tender-index", () => import("../lib/tenders/tender-index"));
vi.mock("@/lib/tenders/regional-rotation", () => import("../lib/tenders/regional-rotation"));
vi.mock("@/lib/tenders/value", () => import("../lib/tenders/value"));
vi.mock("@/lib/tenders/planned-value", () => import("../lib/tenders/planned-value"));
vi.mock("@/lib/tenders/qualification-matrix", () => import("../lib/tenders/qualification-matrix"));
vi.mock("@/lib/tenders/bzp-regions", () => import("../lib/tenders/bzp-regions"));
vi.mock("@/lib/tenders/estimate-workbook", () => import("../lib/tenders/estimate-workbook"));
vi.mock("@/lib/tenders/questions", () => ({ draftTenderQuestions: vi.fn() }));
vi.mock("@/lib/tenders/run-scan", () => ({ emptyScanSettings: vi.fn(), runTenderScan: vi.fn() }));

const actor = { id: "00000000-0000-4000-8000-000000000001" };
const workspaceId = "00000000-0000-4000-8000-000000000002";
const tenderId = "00000000-0000-4000-8000-000000000003";
const eventId = "00000000-0000-4000-8000-000000000004";
const url = "https://tender.test/api/company/tenders";
const estimate = { rows: [], overhead: 0, profit: 0, labor_rate: 30, revision: 1 };

function post(body: Record<string, unknown>): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ workspaceId, tenderId, ...body }),
  });
}

function query(data: unknown) {
  const builder = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  };
  for (const step of [builder.select, builder.eq, builder.order, builder.limit]) step.mockReturnValue(builder);
  return builder;
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.user.mockResolvedValue(actor);
  mock.membership.mockResolvedValue("member");
  mock.access.mockResolvedValue(true);
  mock.service.mockReturnValue({ from: mock.from,rpc:mock.rpc });
  mock.from.mockImplementation((table: string) => { throw new Error(`Unexpected database read: ${table}`); });
});

describe("TenderLoop route authorization and estimate ordering", () => {
  it("downloads the latest saved XLSX with the scope review from the user export endpoint", async () => {
    const tender = query({ id: tenderId });
    const latest = query(null);
    latest.limit.mockResolvedValueOnce({ data: [{ revision: 3, snapshot: estimate }], error: null });
    mock.from.mockReturnValueOnce(tender).mockReturnValueOnce(latest);
    const response = await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=xlsx`));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("TenderLoop_kosztorys_v3.xlsx");
    const workbook = read(await response.arrayBuffer(), { type: "array" });
    expect(workbook.Sheets.Podsumowanie.D3.v).toBe(3);
    expect(workbook.Sheets.Podsumowanie.G9).toBeUndefined();
    expect(workbook.Sheets["Braki i zakres"].A1.v).toBe("Braki cen i przegląd zakresu");
  });

  it("denies GET to a nonmember before creating a service client", async () => {
    mock.membership.mockResolvedValue(null);
    const response = await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=estimate`));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mock.membership).toHaveBeenCalledWith(actor, workspaceId);
    expect(mock.access).not.toHaveBeenCalled();
    expect(mock.service).not.toHaveBeenCalled();
    expect(mock.from).not.toHaveBeenCalled();
  });

  it("denies cross-site POST before the body, authentication and service client", async () => {
    const request = new Request(url, { method: "POST", headers: { "sec-fetch-site": "cross-site" }, body: "not JSON" });
    const body = vi.spyOn(request, "text");
    const response = await POST(request);
    expect(response.status).toBe(403);
    expect(body).not.toHaveBeenCalled();
    expect(mock.user).not.toHaveBeenCalled();
    expect(mock.service).not.toHaveBeenCalled();
  });

  it.each([
    { action: "resolveClarification", level: "approve" },
    { action: "saveEstimate", level: "write" },
  ])("requires the $level level for $action before touching the database", async ({ action, level }) => {
    mock.access.mockResolvedValue(false);
    const response = await POST(post({ action, eventId, resolution: "Zaktualizować wycenę", estimate }));
    expect(response.status).toBe(403);
    expect(mock.access).toHaveBeenCalledExactlyOnceWith({ workspaceId, userId: actor.id, domain: "investments", level });
    expect(mock.service).not.toHaveBeenCalled();
  });

  it("does not fetch or save an estimate revision on the formal stage even with write access", async () => {
    const tender = query({ id: tenderId, status: "formal" });
    mock.from.mockReturnValueOnce(tender);
    const response = await POST(post({ action: "saveEstimate", estimate }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/analizy szczegółowej/) });
    expect(mock.access).toHaveBeenCalledExactlyOnceWith({ workspaceId, userId: actor.id, domain: "investments", level: "write" });
    expect(mock.from).toHaveBeenCalledExactlyOnceWith("tender_cases");
    expect(tender.eq.mock.calls).toEqual([["workspace_id", workspaceId], ["id", tenderId]]);
  });

  it("checks a stale estimate revision in the correct workspace without inserting a revision", async () => {
    const tender = query({ id: tenderId, status: "detailed" });
    const latest = query({ revision: 2 });
    mock.from.mockReturnValueOnce(tender).mockReturnValueOnce(latest);
    const response = await POST(post({ action: "saveEstimate", estimate }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/nowszą wersję/) });
    expect(mock.from.mock.calls).toEqual([["tender_cases"], ["tender_estimate_revisions"]]);
    expect(latest.eq.mock.calls).toEqual([["workspace_id", workspaceId], ["tender_id", tenderId]]);
    expect(latest.order).toHaveBeenCalledExactlyOnceWith("revision", { ascending: false });
    expect(latest.limit).toHaveBeenCalledExactlyOnceWith(1);
  });
});

describe("TenderLoop clarification queue", () => {
  function page(data: unknown, error: unknown = null) {
    const builder = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn(),
      gt: vi.fn(),
      in: vi.fn(),
      not: vi.fn(),
      limit: vi.fn().mockResolvedValue({ data, error }),
    };
    for (const step of [builder.select, builder.eq, builder.order, builder.gt, builder.in, builder.not]) step.mockReturnValue(builder);
    return builder;
  }
  function detailRequest() {
    return GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}`));
  }
  const event = (n: number, when = "2026-12-21T07:00:00Z") => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    kind: "clarification_logged",
    detail: { title: `Odpowiedź ${n}`, source_url: "https://tender.test/source", excerpt: "Zmieniono zakres.", impact: "Sprawdzić wycenę." },
    created_at: when,
  });

  it("returns older pending responses after the 50 newest feed events and omits completed responses", async () => {
    const first = Array.from({ length: 100 }, (_, i) => event(i + 101, `2026-12-21T07:${String(i === 10 ? 59 : 0).padStart(2, "0")}:00Z`));
    const later = event(201, "2026-12-22T07:00:00Z");
    const feed = Array.from({ length: 50 }, (_, i) => ({ id: String(i), kind: "case_changed", detail: {}, created_at: "2026-12-23T00:00:00Z" }));
    const history = page(feed);
    const logged1 = page(first);
    const logged2 = page([later]);
    const resolved1 = page(first.filter((_, i) => i !== 10).map(row => ({ detail: { event_id: row.id } })));
    const resolved2 = page([]);
    mock.from.mockReturnValueOnce(query({ id: tenderId }))
      .mockReturnValueOnce(page([])).mockReturnValueOnce(page([])).mockReturnValueOnce(history)
      .mockReturnValueOnce(query({ revision: 3 })).mockReturnValueOnce(logged1)
      .mockReturnValueOnce(resolved1).mockReturnValueOnce(logged2).mockReturnValueOnce(resolved2);

    const response = await detailRequest();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      tender: { id: tenderId }, events: feed, estimates: { revision: 3 }, pendingClarifications: [later, first[10]],
    });
    expect(history.limit).toHaveBeenCalledExactlyOnceWith(50);
    expect(history.not).toHaveBeenCalledExactlyOnceWith("kind","in","(project_scope_link_reviewed_v1,project_scope_link_revoked_v1)");
    for (const q of [logged1, logged2, resolved1, resolved2]) {
      expect(q.eq.mock.calls.slice(0, 2)).toEqual([["workspace_id", workspaceId], ["tender_id", tenderId]]);
    }
    expect(logged1.eq).toHaveBeenCalledWith("kind", "clarification_logged");
    expect(logged1.order).toHaveBeenCalledExactlyOnceWith("id", { ascending: true });
    expect(logged2.gt).toHaveBeenCalledExactlyOnceWith("id", first[99].id);
    expect(resolved1.eq).toHaveBeenCalledWith("kind", "clarification_resolved");
    expect(resolved1.in).toHaveBeenCalledExactlyOnceWith("detail->>event_id", first.map(row => row.id));
    expect(resolved2.in).toHaveBeenCalledExactlyOnceWith("detail->>event_id", [later.id]);
  });

  it("does not mistake a failed pending-query for an empty queue", async () => {
    mock.from.mockReturnValueOnce(query({ id: tenderId }))
      .mockReturnValueOnce(page([])).mockReturnValueOnce(page([])).mockReturnValueOnce(page([]))
      .mockReturnValueOnce(query({ revision: 0 })).mockReturnValueOnce(page(null, { code: "PGRST205" }));
    const response = await detailRequest();
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("pendingClarifications");
  });
});

describe("Expandable TenderLoop profile", () => {
  const valid = { enabled: true, area_label: "Test", radius_km: 150, center_lat: 52.8, center_lon: 17.2,
    sources: ["bzp","ted"], keywords: ["usługi specjalistyczne"], industries: ["hvac","general_road","design"] };
  it("persists an expanded profile within the current workspace and requires admin access", async () => {
    const saved={...valid,workspace_id:workspaceId};
    const builder={upsert:vi.fn(),select:vi.fn(),single:vi.fn().mockResolvedValue({data:saved,error:null})};
    builder.upsert.mockReturnValue(builder);builder.select.mockReturnValue(builder);
    const events={insert:vi.fn().mockResolvedValue({data:null,error:null})};
    mock.from.mockReturnValueOnce(builder).mockReturnValueOnce(events);
    const result=await POST(post({action:"settings",settings:valid}));
    expect(result.status).toBe(200);
    expect(mock.access).toHaveBeenCalledExactlyOnceWith({workspaceId,userId:actor.id,domain:"investments",level:"admin"});
    expect(builder.upsert).toHaveBeenCalledWith(saved,{onConflict:"workspace_id"});
    expect(events.insert).toHaveBeenCalledWith(expect.objectContaining({workspace_id:workspaceId,kind:"settings_changed",detail:expect.objectContaining({radius_km:150,industries:valid.industries})}));
  });
  it.each([{...valid,radius_km:151},{...valid,industries:["unknown"]},{...valid,industries:[],keywords:[]},{...valid,sources:["unsupported"]}])("rejects invalid selection without writing", async settings=>{
    expect((await POST(post({action:"settings",settings}))).status).toBe(400);
    expect(mock.from).not.toHaveBeenCalled();
  });
});


describe("Tender size API",()=>{
  const thresholds={value_low_max_pln:500000,value_mid_max_pln:2000000};
  it("requires admin access for threshold changes and write access for a verified value",async()=>{
    mock.access.mockResolvedValue(false);
    for(const [action,level] of [["valueThresholds","admin"],["setTenderValue","write"],["setPlannedValue","write"]]){
      expect((await POST(post({action,thresholds,value:null}))).status).toBe(403);
      expect(mock.access).toHaveBeenLastCalledWith({workspaceId,userId:actor.id,domain:"investments",level});
    }
    expect(mock.service).not.toHaveBeenCalled();
  });
  it("explicit unknown clears the existing planned fallback and preserves prior evidence in the audit",async()=>{
    const row={id:tenderId,updated_at:"2026-12-27T10:00:00Z",value_pln:500000,planned_value_pln:180000,planned_value_plan_ref:"2026/BZP 00001447/03/P",planned_value_position:"1.1.13",planned_value_evidence:"confirmed plan"};
    const existing=query(row),updated={update:vi.fn(),eq:vi.fn(),select:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{...row,value_pln:null,planned_value_pln:null},error:null})};
    for(const f of [updated.update,updated.eq,updated.select])f.mockReturnValue(updated);
    const audit={insert:vi.fn().mockResolvedValue({data:null,error:null})};
    mock.from.mockReturnValueOnce(existing).mockReturnValueOnce(updated).mockReturnValueOnce(audit);
    expect((await POST(post({action:"setTenderValue",caseVersion:row.updated_at,value:null}))).status).toBe(200);
    expect(updated.eq).toHaveBeenCalledWith("updated_at",row.updated_at);
    expect(updated.update).toHaveBeenCalledWith(expect.objectContaining({value_pln:null,planned_value_pln:null,planned_value_plan_ref:null,planned_value_position:null,planned_value_source_url:null,planned_value_evidence:null,planned_value_recorded_at:null}));
    expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({kind:"tender_value_changed",detail:expect.objectContaining({previous:expect.objectContaining({planned_value_pln:180000,planned_value_evidence:"confirmed plan"}),current:expect.objectContaining({planned_value_pln:null})})}));
  });
  it("rejects stale mandatory-fact edits and an intervening database change",async()=>{
    const updated_at="2026-12-27T10:00:00Z",row={id:tenderId,updated_at};
    for(const action of ["setTenderValue","setPlannedTenderValue","verifyLocation"]){
      mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action,caseVersion:"stale",value:null,plannedValue:null}))).status).toBe(409);
    }
    const updated={update:vi.fn(),eq:vi.fn(),select:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
    for(const f of [updated.update,updated.eq,updated.select])f.mockReturnValue(updated);
    mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(updated);
    expect((await POST(post({action:"setTenderValue",caseVersion:updated_at,value:null}))).status).toBe(409);
    expect(updated.eq).toHaveBeenCalledWith("updated_at",updated_at);
  });
  it("saves only the value thresholds in the authenticated workspace, preserving scanner settings",async()=>{
    const builder={upsert:vi.fn(),select:vi.fn(),single:vi.fn().mockResolvedValue({data:{...thresholds},error:null})};
    builder.upsert.mockReturnValue(builder);builder.select.mockReturnValue(builder);
    const events={insert:vi.fn().mockResolvedValue({data:null,error:null})};
    mock.from.mockReturnValueOnce(builder).mockReturnValueOnce(events);
    expect((await POST(post({action:"valueThresholds",thresholds}))).status).toBe(200);
    expect(builder.upsert).toHaveBeenCalledWith({workspace_id:workspaceId,...thresholds},{onConflict:"workspace_id"});
    expect(events.insert).toHaveBeenCalledWith(expect.objectContaining({workspace_id:workspaceId,tender_id:null,kind:"value_thresholds_changed"}));
  });
  it("rejects inverted thresholds and never touches another tenant's tender",async()=>{
    expect((await POST(post({action:"valueThresholds",thresholds:{value_low_max_pln:3,value_mid_max_pln:1}}))).status).toBe(400);
    expect(mock.from).not.toHaveBeenCalled();
    const missing=query(null);mock.from.mockReturnValueOnce(missing);
    expect((await POST(post({action:"setTenderValue",value:null}))).status).toBe(404);
    expect(missing.eq.mock.calls).toEqual([["workspace_id",workspaceId],["id",tenderId]]);
    expect(mock.from).toHaveBeenCalledExactlyOnceWith("tender_cases");
  });
});

describe("TenderLoop regional history API",()=>{
  const settings={enabled:true,sources:["bzp","ted"]};
  it("uses the requested bounded slice and retains the legacy recent default",async()=>{
    mock.from.mockReturnValueOnce(query(settings)).mockReturnValueOnce(query(settings));
    vi.mocked(runTenderScan).mockResolvedValue({status:"ok",summary:{created:0}} as Awaited<ReturnType<typeof runTenderScan>>);
    expect((await POST(post({action:"regionalScan",province:"PL30",window:"d41-50"}))).status).toBe(200);
    expect(vi.mocked(runTenderScan)).toHaveBeenLastCalledWith(expect.objectContaining({workspaceId,mode:"regional",regionalProvince:"PL30",regionalWindow:"d41-50"}));
    expect((await POST(post({action:"regionalScan",province:"PL30"}))).status).toBe(200);
    expect(vi.mocked(runTenderScan)).toHaveBeenLastCalledWith(expect.objectContaining({regionalWindow:"recent"}));
  });
  it("rejects an arbitrary window+normal scan and invalid provincial date ranges before provider use",async()=>{
    mock.from.mockReturnValueOnce(query(settings)).mockReturnValueOnce(query(settings));
    expect((await POST(post({action:"regionalScan",province:"PL30",window:"31-60"}))).status).toBe(400);
    expect((await POST(post({action:"scan",window:"d31-40"}))).status).toBe(400);
    expect(runTenderScan).not.toHaveBeenCalled();
  });
});

describe("opt-in paginated TenderLoop index",()=>{
  it("authenticates read scope then returns bounded list, exact counts and opaque continuation",async()=>{
    const profile={workspace_id:workspaceId,radius_km:40,center_lat:52.808,center_lon:17.199};
    const settings=query(profile),runs=query(null),planned={select:vi.fn(),eq:vi.fn(),in:vi.fn().mockResolvedValue({data:[],error:null})};planned.select.mockReturnValue(planned);planned.eq.mockReturnValue(planned);
    runs.limit.mockResolvedValueOnce({data:[],error:null});
    mock.from.mockReturnValueOnce(settings).mockReturnValueOnce(planned).mockReturnValueOnce(runs);
    mock.rpc.mockResolvedValueOnce({error:null,data:{tenders:[
      {id:tenderId,created_at:"2026-01-02T00:00:00+00:00",title:"A"},
      {id:eventId,created_at:"2026-01-01T00:00:00+00:00",title:"B"}],total:42,mapTotal:41,workspaceTotal:340,phaseCounts:{new:42},locationCounts:{inside:41,mixed:1,outside:298},worksiteSubsetCounts:{partial:0,multi:1},deadlineCounts:{open:42}}});
    const result=await GET(new Request(url+"?workspaceId="+workspaceId+"&format=index&limit=1"));
    expect(result.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith("read_tender_index",expect.objectContaining({p_workspace:workspaceId,p_limit:1,p_location:"local",p_deadline:"open",p_phase:"active",p_map:false}));
    expect(await result.json()).toMatchObject({tenders:[{id:tenderId,title:"A",value_tier:null}],counts:{total:42,workspaceTotal:340},index:{hasMore:true,nextCursor:expect.any(String),truncated:false}});
  });
  it("rejects invalid filters and denied workspaces before RPC",async()=>{
    const settings=query({radius_km:40,center_lat:52.808,center_lon:17.199});
    mock.from.mockReturnValueOnce(settings);
    expect((await GET(new Request(url+"?workspaceId="+workspaceId+"&format=map&limit=251"))).status).toBe(400);
    expect(mock.rpc).not.toHaveBeenCalled();
    mock.membership.mockResolvedValueOnce(null);
    expect((await GET(new Request(url+"?workspaceId="+workspaceId+"&format=index"))).status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});

describe("bounded deadline agenda GET",()=>{
  it("uses separately scoped agenda RPC and exact counts, not index page rows",async()=>{
    mock.from.mockReturnValueOnce(query({workspace_id:workspaceId,radius_km:40,center_lat:52.808,center_lon:17.199}));
    mock.rpc.mockResolvedValueOnce({error:null,data:{deadlines:[
      {tenderId,kind:"offer",at:"2027-01-02T09:00:00+00:00",title:"A",status:"new",location_bucket:"inside"},
      {tenderId,kind:"questions",at:"2027-01-02T10:00:00+00:00",title:"A",status:"new",location_bucket:"inside"}],total:42,caseTotal:36,kindCounts:{offer:36,questions:6,visit:0}}});
    const result=await GET(new Request(url+"?workspaceId="+workspaceId+"&format=agenda&limit=1&days=7"));
    expect(result.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith("read_tender_agenda",expect.objectContaining({p_workspace:workspaceId,p_limit:1,p_location:"local",p_phase:"active",p_kind:"all",p_past:false}));
    expect(await result.json()).toMatchObject({deadlines:[{tenderId,kind:"offer"}],counts:{total:42,caseTotal:36},agenda:{days:7,hasMore:true,nextCursor:expect.any(String),period:"upcoming"}});
  });
  it("rejects malformed or cross-tenant agenda reads before RPC",async()=>{
    mock.from.mockReturnValueOnce(query({radius_km:40,center_lat:52.808,center_lon:17.199}));
    expect((await GET(new Request(url+"?workspaceId="+workspaceId+"&format=agenda&days=91"))).status).toBe(400);
    mock.membership.mockResolvedValueOnce(null);
    expect((await GET(new Request(url+"?workspaceId="+workspaceId+"&format=agenda"))).status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});

describe("opt-in rotation settings",()=>{
  const rotation={enabled:true,provinces:["PL30","PL04"],windows:["recent","d15-22"],cadence_days:2};
  it("uses admin access and an enabled BZP profile before persisting rotation only",async()=>{
    const settings=query({enabled:true,sources:["bzp"]});
    const result={settings:rotation,effectiveEnabled:true};
    const builder={upsert:vi.fn().mockResolvedValue({data:null,error:null})},events={insert:vi.fn().mockResolvedValue({data:null,error:null})};
    mock.from.mockReturnValueOnce(settings).mockReturnValueOnce(builder).mockReturnValueOnce(events);
    mock.rpc.mockResolvedValueOnce({data:result,error:null});
    const response=await POST(post({action:"rotationSettings",rotation}));
    expect(response.status).toBe(200);
    expect(mock.access).toHaveBeenCalledWith({workspaceId,userId:actor.id,domain:"investments",level:"admin"});
    expect(builder.upsert).toHaveBeenCalledWith({workspace_id:workspaceId,...rotation},{onConflict:"workspace_id"});
    expect(mock.rpc).toHaveBeenCalledWith("read_tender_rotation",{p_workspace:workspaceId});
    expect(await response.json()).toMatchObject({ok:true,rotation:result});
  });
  it("blocks unapproved, invalid, and source-disabled configuration",async()=>{
    mock.access.mockResolvedValueOnce(false);
    expect((await POST(post({action:"rotationSettings",rotation}))).status).toBe(403);
    expect(mock.service).not.toHaveBeenCalled();
    expect((await POST(post({action:"rotationSettings",rotation:{...rotation,cadence_days:0}}))).status).toBe(400);
    mock.from.mockReturnValueOnce(query({enabled:true,sources:["ted"]}));
    expect((await POST(post({action:"rotationSettings",rotation}))).status).toBe(400);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("reads only authorized workspace rotation state",async()=>{
    mock.rpc.mockResolvedValueOnce({data:{effectiveEnabled:false},error:null});
    expect((await GET(new Request(url+"?workspaceId="+workspaceId+"&format=rotation"))).status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("read_tender_rotation",{p_workspace:workspaceId});
    mock.rpc.mockClear();mock.membership.mockResolvedValueOnce(null);
    expect((await GET(new Request(url+"?workspaceId="+workspaceId+"&format=rotation"))).status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});

describe("TenderLoop deferred discovery read-only view",()=>{
  it("only reads the authenticated workspace and rejects invalid pages",async()=>{
    mock.rpc.mockResolvedValueOnce({data:{items:[],total:0,workspaceTotal:0},error:null});
    const base=url+"?workspaceId="+workspaceId+"&format=deferred";
    expect((await GET(new Request(base+"&filter=manual&page=2"))).status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("read_tender_deferred_review",{p_workspace:workspaceId,p_filter:"manual",p_page:2});
    mock.rpc.mockClear();
    expect((await GET(new Request(base+"&page=99"))).status).toBe(400);
    expect((await GET(new Request(base+"&filter=unknown"))).status).toBe(400);
    mock.membership.mockResolvedValueOnce(null);
    expect((await GET(new Request(base))).status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});

describe("TenderLoop Open Nexus coverage read-only",()=>{
 it("requires membership and validates bounded hours, without exposing global configuration writes",async()=>{
  const base=url+"?workspaceId="+workspaceId+"&format=open_nexus_coverage";
  mock.rpc.mockResolvedValueOnce({data:{enabled:false,schedulerInstalled:false,windows:[]},error:null});
  const settings=query({enabled:true,open_nexus_daily_enabled:false});mock.from.mockReturnValueOnce(settings);
  const response=await GET(new Request(base+"&hours=24"));expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({coverage:{workspaceDailyEnabled:false,dailyScannerEnabled:true,canManageDaily:false}});
  expect(settings.eq).toHaveBeenCalledWith("workspace_id",workspaceId);
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("tender_open_nexus_coverage",{p_hours:24});mock.rpc.mockClear();
  expect((await GET(new Request(base+"&hours=99"))).status).toBe(400);
  mock.membership.mockResolvedValueOnce(null);expect((await GET(new Request(base))).status).toBe(403);expect(mock.rpc).not.toHaveBeenCalled();
 });
});

describe("Open Nexus workspace daily opt-in",()=>{
 it("denies members and invalid decisions; admin explicit scoped only",async()=>{
  expect((await POST(post({action:"openNexusDaily",enabled:true}))).status).toBe(403);
  expect(mock.rpc).not.toHaveBeenCalled();
  mock.membership.mockResolvedValue("admin");
  expect((await POST(post({action:"openNexusDaily",enabled:"true"}))).status).toBe(400);
  mock.from.mockReturnValueOnce(query({enabled:false}));
  expect((await POST(post({action:"openNexusDaily",enabled:true}))).status).toBe(400);
  expect(mock.rpc).not.toHaveBeenCalled();
  const settings=query({enabled:true}),insert=vi.fn().mockResolvedValue({data:null,error:null});
  mock.from.mockReturnValueOnce(settings).mockReturnValueOnce({insert});
  mock.rpc.mockResolvedValueOnce({data:true,error:null});
  const res=await POST(post({action:"openNexusDaily",enabled:true}));
  expect(res.status).toBe(200);
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("set_tender_open_nexus_daily",{p_workspace:workspaceId,p_enabled:true});
  expect(settings.eq).toHaveBeenCalledWith("workspace_id",workspaceId);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({workspace_id:workspaceId,kind:"open_nexus_daily_changed"}));
 });
});
describe("Open Nexus hourly consent action",()=>{
 it("requires owner/admin and explicit consent; daily opt-in does not write hourly",async()=>{
  expect((await POST(post({action:"openNexusHourly",enabled:true}))).status).toBe(403);
  expect(mock.rpc).not.toHaveBeenCalled();
  mock.membership.mockResolvedValue("owner");
  const settings=query({enabled:true}),insert=vi.fn().mockResolvedValue({data:null,error:null});
  mock.from.mockReturnValueOnce(settings).mockReturnValueOnce({insert});
  mock.rpc.mockResolvedValueOnce({data:true,error:null});
  expect((await POST(post({action:"openNexusHourly",enabled:true}))).status).toBe(200);
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("set_tender_open_nexus_hourly",{p_workspace:workspaceId,p_enabled:true});
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({workspace_id:workspaceId,kind:"open_nexus_hourly_changed"}));
 });
});
describe("TenderLoop Open Nexus local candidate preview",()=>{
 it("requires membership and only invokes the bounded workspace read RPC",async()=>{
  const base=url+"?workspaceId="+workspaceId+"&format=open_nexus_candidates";
  mock.rpc.mockResolvedValueOnce({data:{state:"ok",candidates:[],counts:{totalLocal:0}},error:null});
  expect((await GET(new Request(base+"&limit=50"))).status).toBe(200);
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("read_tender_open_nexus_candidates",{p_workspace:workspaceId,p_limit:50});mock.rpc.mockClear();
  expect((await GET(new Request(base+"&limit=101"))).status).toBe(400);
  mock.membership.mockResolvedValueOnce(null);expect((await GET(new Request(base))).status).toBe(403);expect(mock.rpc).not.toHaveBeenCalled();
 });
});

describe("workspace-scoped buyer history",()=>{
 it("selects only the stored buyer in the authorized workspace, never request buyer",async()=>{
  const stored=query({id:tenderId,buyer:"Gmina testowa"});
  const other="00000000-0000-4000-8000-000000000051";
  const history=Object.assign(query(null),{neq:vi.fn()});history.neq.mockReturnValue(history);
  history.limit.mockResolvedValueOnce({data:[{id:other,title:"Inny przetarg",buyer:"Gmina testowa",status:"new",source_url:"https://example.com/public"}],count:1,error:null});
  const events=Object.assign(query(null),{in:vi.fn()});events.in.mockReturnValue(events);
  events.limit.mockResolvedValueOnce({data:[{tender_id:other,detail:{outcome:"selected",bidder:"Wykonawca testowy",gross:750000,sourceUrl:"https://example.com/award",publishedAt:"2026-12-19T10:00:00Z"}}],error:null});
  mock.from.mockReturnValueOnce(stored).mockReturnValueOnce(history).mockReturnValueOnce(events);
  const response=await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=buyer-history&buyer=Obca+firma`));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({history:{buyer:"Gmina testowa",total:1,cases:[{id:other,award:{bidder:"Wykonawca testowy",gross:750000}}]}});
  expect(stored.eq.mock.calls).toEqual([["workspace_id",workspaceId],["id",tenderId]]);
  expect(history.eq.mock.calls).toEqual([["workspace_id",workspaceId],["buyer","Gmina testowa"]]);
  expect(history.neq).toHaveBeenCalledWith("id",tenderId);expect(history.limit).toHaveBeenCalledWith(25);
  expect(events.eq.mock.calls).toEqual([["workspace_id",workspaceId],["kind","market_award_logged"]]);expect(events.in).toHaveBeenCalledWith("tender_id",[other]);expect(events.limit).toHaveBeenCalledWith(101);
 });
 it("does not query any other buyer if the case has none",async()=>{
  mock.from.mockReturnValueOnce(query({id:tenderId,buyer:null}));
  const r=await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=buyer-history&buyer=Obca`));
  expect(r.status).toBe(200);expect(await r.json()).toMatchObject({history:{buyer:null,total:0,cases:[]}});expect(mock.from).toHaveBeenCalledTimes(1);
 });
 it("blocks unauthorized buyer history before opening database",async()=>{
  mock.access.mockResolvedValue(false);
  const r=await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=buyer-history`));
  expect(r.status).toBe(403);expect(mock.service).not.toHaveBeenCalled();
 });
});

it("market portfolio reads separately scoped bounded event kinds and only workspace cases",async()=>{
 const k=["hypothetical_price_frozen","market_opening_logged","market_award_logged"];
 const reads=k.map((kind,i)=>{const q=query(null);q.limit.mockResolvedValueOnce({data:i===0?[{tender_id:tenderId,kind,detail:{gross:100,not_submitted:true}}]:[],error:null});return q;});
 const cases=query(null); const inFn=vi.fn().mockReturnValue(cases);Object.assign(cases,{in:inFn});cases.limit.mockResolvedValueOnce({data:[{id:tenderId,title:"A"}],error:null});
 mock.from.mockReturnValueOnce(reads[0]).mockReturnValueOnce(reads[1]).mockReturnValueOnce(reads[2]).mockReturnValueOnce(cases);
 const response=await GET(new Request(`${url}?workspaceId=${workspaceId}&format=market-portfolio`));expect(response.status).toBe(200);
 expect((await response.json()).portfolio.totals).toMatchObject({cases:1,benchmarks:1,unknownAward:1});
 reads.forEach((q,i)=>{expect(q.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(q.eq).toHaveBeenCalledWith("kind",k[i]);expect(q.limit).toHaveBeenCalledWith(51);});
 expect(cases.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(inFn).toHaveBeenCalledWith("id",[tenderId]);
});

describe("preparation team responsibility",()=>{
 const assignee="00000000-0000-4000-8000-000000000005",version="2026-12-23T09:00:00Z";
 const row={id:tenderId,updated_at:version,formal_checklist:{offer_record:{revision:1},preparation_tasks:{formal:{status:"done",anchor:null}}}};
 it("checks workspace and writer before returning minimal eligible member IDs",async()=>{
   const tender=query(row);
   const members=query(null);
   members.limit.mockResolvedValue({data:[{user_id:actor.id,role:"owner",email:"secret@example.com"},{user_id:assignee,role:"viewer"},{user_id:eventId,role:"member"}],error:null});
   mock.access.mockImplementation(async ({userId}:{userId:string})=>userId!==eventId);
   mock.from.mockReturnValueOnce(tender).mockReturnValueOnce(members);
   const response=await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=preparation-team`));
   expect(response.status).toBe(200);
   expect(await response.json()).toEqual({members:[{id:actor.id,role:"owner",self:true}]});
   expect(members.eq).toHaveBeenCalledWith("workspace_id",workspaceId);
   expect(members.select).toHaveBeenCalledWith("user_id,role");
 });
 it("does not fetch membership for read-only access",async()=>{
   mock.access.mockImplementation(async ({level}:{level:string})=>level==="read");
   mock.from.mockReturnValueOnce(query(row));
   const response=await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=preparation-team`));
   expect(response.status).toBe(403);
   expect(mock.from).not.toHaveBeenCalledWith("workspace_members");
 });
 it("rejects foreign/missing and unauthorized target IDs before mutation",async()=>{
   for (const membership of [null,{user_id:assignee,role:"viewer"}]){
     const member=query(membership);mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(member);
     const response=await POST(post({action:"assignPreparationTask",taskId:"formal",caseVersion:version,assignee}));
     expect(response.status).toBe(403);
     expect(member.eq).toHaveBeenCalledWith("workspace_id",workspaceId);
     expect(member.eq).toHaveBeenCalledWith("user_id",assignee);
   }
   expect(mock.from.mock.calls.filter(([table])=>table==="tender_events")).toHaveLength(0);
 });
 it("rejects stale case and does not resolve a member",async()=>{
   mock.from.mockReturnValueOnce(query(row));
   expect((await POST(post({action:"assignPreparationTask",taskId:"formal",caseVersion:"stale",assignee}))).status).toBe(409);
   expect(mock.from).not.toHaveBeenCalledWith("workspace_members");
 });
 it("assigns through version guarded update and audit, preserves reserved state",async()=>{
   const member=query({user_id:assignee,role:"member"});
   const updated={...query(row),update:vi.fn()};
   updated.update.mockReturnValue(updated);
   const insert=vi.fn().mockResolvedValue({data:null,error:null});
   mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(member).mockReturnValueOnce(updated).mockReturnValueOnce({insert});
   const response=await POST(post({action:"assignPreparationTask",taskId:"formal",caseVersion:version,assignee}));
   expect(response.status).toBe(200);
   expect(updated.eq).toHaveBeenCalledWith("updated_at",version);
   expect(updated.eq).toHaveBeenCalledWith("workspace_id",workspaceId);
   expect(updated.update).toHaveBeenCalledWith({formal_checklist:{offer_record:{revision:1},preparation_tasks:{formal:{status:"done",anchor:null,assignee,assigned_by:actor.id,assigned_at:expect.any(String)}}}});
   expect(insert).toHaveBeenCalledWith(expect.objectContaining({kind:"preparation_task_assignment_changed",actor_id:actor.id,detail:{task:"formal",assignee}}));
 });
});

describe("SWZ document task list",()=>{
 const version="2026-12-25T09:00:00Z",deadline="2027-01-05T08:00:00.000Z",docId="00000000-0000-4000-8000-000000000009";
 const row={id:tenderId,status:"formal",updated_at:version,offer_deadline:deadline,formal_checklist:{fit_scope:true,preparation_tasks:{formal:{status:"done"}},qualification_matrix:{safe:true}}};
 const doc={id:docId,title:"SWZ.pdf",version:1,created_at:version,source_url:null,content_excerpt:"Do oferty należy dołączyć formularz ofertowy."};
 const key=JSON.stringify([[docId,1,new Date(version).toISOString()]]);
 const candidate={id:docId+":0:offer_form",label:"Formularz ofertowy",stage:"offer",assignee:eventId,internalDue:"2027-01-04",status:"ready"};
 const review={documentKey:key,offerAnchor:deadline,confirmed:true,tasks:[candidate]};
 function docs(count=1){const q=query(null);q.limit.mockResolvedValueOnce({data:[doc],count,error:null});return q;}
 function pending(){const q=query(null);q.limit.mockResolvedValueOnce({data:[],error:null});return q;}
 function members(data:unknown){const q=query(null);Object.assign(q,{in:vi.fn().mockReturnValue(q)});q.limit.mockResolvedValueOnce({data,error:null});return q;}
 it("validates current scoped source, team membership, exact CAS and preserves prior checklist",async()=>{
  const d=docs(),m=members([{user_id:eventId,role:"member"}]),u={...query(row),update:vi.fn()};u.update.mockReturnValue(u);
  const insert=vi.fn().mockResolvedValue({data:null,error:null});
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(d).mockReturnValueOnce(pending()).mockReturnValueOnce(m).mockReturnValueOnce(u).mockReturnValueOnce({insert});
  const response=await POST(post({action:"saveSwzDocumentTasks",caseVersion:version,review}));expect(response.status).toBe(200);
  expect(d.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(d.eq).toHaveBeenCalledWith("tender_id",tenderId);expect(m.eq).toHaveBeenCalledWith("workspace_id",workspaceId);
  expect(u.eq).toHaveBeenCalledWith("updated_at",version);expect(u.update).toHaveBeenCalledWith({formal_checklist:{...row.formal_checklist,swz_document_tasks:expect.objectContaining({tasks:[expect.objectContaining({id:candidate.id,source:expect.objectContaining({documentId:docId,version:1,quote:doc.content_excerpt})})]})}});
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({kind:"swz_document_tasks_reviewed",actor_id:actor.id}));
 });
 it("rejects stale case, truncated docs, forged source and foreign assignee before mutation",async()=>{
  mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"saveSwzDocumentTasks",caseVersion:"stale",review}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs(76));expect((await POST(post({action:"saveSwzDocumentTasks",caseVersion:version,review}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs());expect((await POST(post({action:"saveSwzDocumentTasks",caseVersion:version,review:{...review,tasks:[{...candidate,id:"forged"}]}}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs()).mockReturnValueOnce(pending()).mockReturnValueOnce(members([]));expect((await POST(post({action:"saveSwzDocumentTasks",caseVersion:version,review}))).status).toBe(403);
  mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"update",caseVersion:version,patch:{formal_checklist:{swz_document_tasks:true}}}))).status).toBe(400);
 });
});

describe("custom preparation actions",()=>{
 const version="2026-12-25T09:00:00Z",row={id:tenderId,status:"formal",updated_at:version,offer_deadline:"2027-01-05T08:00:00Z",formal_checklist:{fit_scope:true,swz_document_tasks:{schema:1}}};
 const operation={kind:"create",task:{label:"Przygotuj ofertę",after:["formal"],due:"2027-01-04",minutes:120,assignee:eventId}};
 it("checks scoped member and CAS, preserves checklist and records actor",async()=>{
  const member=query({user_id:eventId,role:"member"}),u={...query(row),update:vi.fn()};u.update.mockReturnValue(u);
  const insert=vi.fn().mockResolvedValue({data:null,error:null});
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(member).mockReturnValueOnce(u).mockReturnValueOnce({insert});
  expect((await POST(post({action:"changeCustomPreparation",caseVersion:version,operation}))).status).toBe(200);
  expect(member.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(u.eq).toHaveBeenCalledWith("updated_at",version);
  expect(u.update).toHaveBeenCalledWith({formal_checklist:{...row.formal_checklist,custom_preparation_tasks:expect.objectContaining({tasks:[expect.objectContaining({label:"Przygotuj ofertę",by:actor.id,after:["formal"],status:"open",minutes:120,assignee:eventId})]})}});
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({kind:"custom_preparation_changed",actor_id:actor.id}));
 });
 it("rejects prior version, before first acceptance, missing assignee, reserved metadata injection",async()=>{
  mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"changeCustomPreparation",caseVersion:"stale",operation}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query({...row,status:"new"}));expect((await POST(post({action:"changeCustomPreparation",caseVersion:version,operation}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(query(null));expect((await POST(post({action:"changeCustomPreparation",caseVersion:version,operation}))).status).toBe(403);
  mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"update",caseVersion:version,patch:{formal_checklist:{custom_preparation_tasks:true}}}))).status).toBe(400);
 });
});

describe("final offer package freeze",()=>{
 const version="2026-12-25T09:00:00Z",deadline="2099-01-05T08:00:00.000Z",docId="00000000-0000-4000-8000-000000000009";
 const doc={id:docId,title:"SWZ.pdf",version:1,created_at:version,source_url:null,content_excerpt:"Do oferty należy dołączyć formularz ofertowy."};
 const key=JSON.stringify([[docId,1,new Date(version).toISOString()]]);
 const candidate={id:docId+":0:offer_form",label:"Formularz ofertowy",stage:"offer",assignee:null,internalDue:null,status:"ready",kind:"offer_form",source:{documentId:docId,title:doc.title,version:1,quote:doc.content_excerpt,offset:0,pageLabel:null}};
 const book={schema:1,documentKey:key,offerAnchor:deadline,recordedAt:version,recordedBy:actor.id,tasks:[candidate]};
 const row={id:tenderId,status:"priced",updated_at:version,offer_deadline:deadline,formal_checklist:{fit_scope:true,swz_document_tasks:book}};
 const snapshot={rows:[{id:"A",label:"Malowanie",unit:"m2",quantity:10,source:"boq",applies_to:["boq","design","full"],material:12,labor_hours:1,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed"}],labor_rate:30,overhead:0,profit:0,scope_checks:{}};
 const member={name:"oferta.txt",size:5,sha256:"a".repeat(64)},f={...member,id:"0:"+member.sha256,format:"txt",problem:null};
 const review={revision:3,confirmed:true,zip:{size:101,sha256:"b".repeat(64),members:[member]},files:[f],tasks:{[candidate.id]:{files:[f.id],formats:["txt"],formatBasis:"SWZ",contentConfirmed:true}},fileReviews:{[f.id]:{validity:"not_required",validUntil:"",validityBasis:"Ręczna kontrola"}},signature:{status:"checked",basis:"Sprawdzono lokalnie"}};
 function docs(count=1){const q=query(null);q.limit.mockResolvedValueOnce({data:[doc],count,error:null});return q;}
 function pending(){const q=query(null);q.limit.mockResolvedValueOnce({data:[],error:null});return q;}
 it("requires approval, checks scoped latest complete revision and preserves immutable history under case CAS",async()=>{
  mock.access.mockResolvedValueOnce(false);expect((await POST(post({action:"freezeOfferPackage",caseVersion:version,review}))).status).toBe(403);
  expect(mock.access).toHaveBeenLastCalledWith({workspaceId,userId:actor.id,domain:"investments",level:"approve"});
  const d=docs(),latest=query({revision:3,snapshot}),u={...query(row),update:vi.fn()};u.update.mockReturnValue(u);const insert=vi.fn().mockResolvedValue({data:null,error:null});
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(d).mockReturnValueOnce(latest).mockReturnValueOnce(pending()).mockReturnValueOnce(u).mockReturnValueOnce({insert});
  const response=await POST(post({action:"freezeOfferPackage",caseVersion:version,review}));expect(response.status).toBe(201);
  expect(latest.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(latest.eq).toHaveBeenCalledWith("tender_id",tenderId);expect(d.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(u.eq).toHaveBeenCalledWith("updated_at",version);
  expect(u.update).toHaveBeenCalledWith({formal_checklist:{...row.formal_checklist,offer_package_freezes:[expect.objectContaining({revision:3,zip:review.zip,recordedBy:actor.id})]}});
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({kind:"offer_package_frozen",detail:{revision:3,zip_sha256:review.zip.sha256,files:1}}));
 });
 it("refuses a stale card, missing docs, newer estimate, and generic overwrite",async()=>{
  mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"freezeOfferPackage",caseVersion:"stale",review}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs(76));expect((await POST(post({action:"freezeOfferPackage",caseVersion:version,review}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs()).mockReturnValueOnce(query({revision:4,snapshot})).mockReturnValueOnce(pending());expect((await POST(post({action:"freezeOfferPackage",caseVersion:version,review}))).status).toBe(409);
  mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"update",caseVersion:version,patch:{formal_checklist:{offer_package_freezes:true}}}))).status).toBe(400);
 });
});

describe("supply request drafts",()=>{
 const version="2026-12-25T09:00:00Z",row={id:tenderId,status:"detailed",updated_at:version,formal_checklist:{fit_scope:true}};
 const snapshot={rows:[{id:"A",label:"Montaż",reference:"PZT 1",unit:"m",quantity:10,source:"boq",applies_to:["boq","full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"pending"}],labor_rate:30,overhead:0,profit:0};
 const review={name:"Pakiet rur",industry:"sanitary",revision:3,documentKey:"[]",selections:[{rowId:"A",materialIndex:null,name:"Rura DN100",unit:"m",required:11,purchased:12,basis:"Pomiar PZT 1"}],confirmed:true};
 function docs(count=0){const q=query(null);q.limit.mockResolvedValueOnce({data:[],count,error:null});return q;}
 function pending(){const q=query(null);q.limit.mockResolvedValueOnce({data:[],error:null});return q;}
 it("binds saved FULL and exact source set under scoped CAS; writes only reviewed draft metadata",async()=>{
 const d=docs(),latest=query({revision:3,snapshot}),u={...query(row),update:vi.fn()};u.update.mockReturnValue(u);const insert=vi.fn().mockResolvedValue({data:null,error:null});
 mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(d).mockReturnValueOnce(latest).mockReturnValueOnce(pending()).mockReturnValueOnce(u).mockReturnValueOnce({insert});
 expect((await POST(post({action:"saveSupplyRequest",caseVersion:version,review}))).status).toBe(201);
 expect(mock.access).toHaveBeenLastCalledWith({workspaceId,userId:actor.id,domain:"investments",level:"write"});
 expect(d.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(latest.eq).toHaveBeenCalledWith("tender_id",tenderId);expect(u.eq).toHaveBeenCalledWith("updated_at",version);
 const update=u.update.mock.calls[0][0];expect(update.formal_checklist).toMatchObject({fit_scope:true,supply_request_book:{schema:1,packs:[{name:"Pakiet rur",revision:3,lines:[{required:11,purchased:12,unit:"m",mode:"manual"}],replies:[]}]}});expect(insert).toHaveBeenCalledWith(expect.objectContaining({kind:"supply_request_drafted"}));
 const saved={...row,formal_checklist:update.formal_checklist},packId=update.formal_checklist.supply_request_book.packs[0].id;
 const u2={...query(saved),update:vi.fn()};u2.update.mockReturnValue(u2);
 mock.from.mockReturnValueOnce(query(saved)).mockReturnValueOnce(u2).mockReturnValueOnce({insert});
 expect((await POST(post({action:"recordSupplyReply",caseVersion:version,packId,review:{supplier:"Dostawca",source:"Nr 15",received:"2026-12-24",expires:null,coverage:"partial",scope:"Bez transportu",amount:100,priceType:"net",confirmed:true}}))).status).toBe(201);
 expect(u2.update).toHaveBeenCalledWith({formal_checklist:{...saved.formal_checklist,supply_request_book:{schema:1,packs:[expect.objectContaining({id:packId,replies:[expect.objectContaining({amount:100,priceType:"net",coverage:"partial"})]})]}}});
 });
 it("refuses stale case, wrong source set, changed estimate and generic overwrite",async()=>{
 mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"saveSupplyRequest",caseVersion:"stale",review}))).status).toBe(409);
 mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs(1)).mockReturnValueOnce(query({revision:3,snapshot}));expect((await POST(post({action:"saveSupplyRequest",caseVersion:version,review}))).status).toBe(409);
 mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs()).mockReturnValueOnce(query({revision:4,snapshot})).mockReturnValueOnce(pending());expect((await POST(post({action:"saveSupplyRequest",caseVersion:version,review}))).status).toBe(409);
 mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"update",caseVersion:version,patch:{formal_checklist:{supply_request_book:true}}}))).status).toBe(400);
 });
});

describe("work schedule from tender estimate",()=>{
 const version="2026-12-25T09:00:00Z",row={id:tenderId,status:"detailed",updated_at:version,formal_checklist:{fit_scope:true}};
 const snapshot={rows:[{id:"A",label:"Montaż",reference:"PZT 1",unit:"m",quantity:20,source:"boq",applies_to:["boq","full"],material:12,labor_hours:1,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed"}],labor_rate:30,overhead:0,profit:0};
 const review={name:"Plan robót",start:"2027-01-04",target:null,weekdays:[1,2,3,4,5],excluded:[],capacity:4,tasks:[{id:eventId,name:"Montaż",rowIds:["A"],after:[],mode:"labor",crew:2,hours:8,rate:null,days:null,basis:"Brygada zatwierdzona"}],revision:3,documentKey:"[]",confirmed:true};
 function docs(count=0){const q=query(null);q.limit.mockResolvedValueOnce({data:[],count,error:null});return q;}
 function pending(){const q=query(null);q.limit.mockResolvedValueOnce({data:[],error:null});return q;}
 it("binds actual scoped estimate and source, persists independent schedule under case CAS",async()=>{
 const d=docs(),latest=query({revision:3,snapshot}),u={...query(row),update:vi.fn()};u.update.mockReturnValue(u);const insert=vi.fn().mockResolvedValue({data:null,error:null});
 mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(d).mockReturnValueOnce(latest).mockReturnValueOnce(pending()).mockReturnValueOnce(u).mockReturnValueOnce({insert});
 expect((await POST(post({action:"saveWorkSchedule",caseVersion:version,review}))).status).toBe(201);
 expect(mock.access).toHaveBeenLastCalledWith({workspaceId,userId:actor.id,domain:"investments",level:"write"});
 expect(latest.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(latest.eq).toHaveBeenCalledWith("tender_id",tenderId);expect(u.eq).toHaveBeenCalledWith("updated_at",version);
 expect(u.update).toHaveBeenCalledWith({formal_checklist:{fit_scope:true,work_schedule_book:{schema:1,plans:[expect.objectContaining({name:"Plan robót",revision:3,tasks:[expect.objectContaining({mode:"labor",sources:[expect.objectContaining({id:"A",quantity:20,laborHours:1})]})]})]}}});
 expect(insert).toHaveBeenCalledWith(expect.objectContaining({kind:"work_schedule_saved",detail:expect.objectContaining({days:2,unassignedRows:0})}));
 });
 it("rejects stale case, wrong source set, changed estimate and generic overwrite",async()=>{
 mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"saveWorkSchedule",caseVersion:"stale",review}))).status).toBe(409);
 mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs(1)).mockReturnValueOnce(query({revision:3,snapshot}));expect((await POST(post({action:"saveWorkSchedule",caseVersion:version,review}))).status).toBe(409);
 mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(docs()).mockReturnValueOnce(query({revision:4,snapshot})).mockReturnValueOnce(pending());expect((await POST(post({action:"saveWorkSchedule",caseVersion:version,review}))).status).toBe(409);
 mock.from.mockReturnValueOnce(query(row));expect((await POST(post({action:"update",caseVersion:version,patch:{formal_checklist:{work_schedule_book:true}}}))).status).toBe(400);
 });
});

describe("frozen realization basis scoped read",()=>{
 const record={schema:1,revision:3,documentKey:"[]",offerAnchor:"2027-01-05T08:00:00Z",bookRecordedAt:"2026-12-25T09:00:00Z",recordedAt:"2026-12-26T10:00:00Z",recordedBy:actor.id,zip:{size:101,sha256:"b".repeat(64),members:[{name:"oferta.txt",size:5,sha256:"a".repeat(64)}]},signature:{status:"checked",basis:"Sprawdzono lokalnie"}};
 const tender={id:tenderId,status:"submitted",formal_checklist:{offer_package_freezes:[record]}};
 const snapshot={rows:[{id:"A",label:"Malowanie",unit:"m2",quantity:10,source:"boq",applies_to:["boq","design","full"],material:12,labor_hours:1,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed"}],labor_rate:30,overhead:20,profit:25};
 const request=(patch:Record<string,string>={})=>new Request(url+"?"+new URLSearchParams({workspaceId,tenderId,format:"frozen-cost-basis",revision:"3",zipSha:record.zip.sha256,recordedAt:record.recordedAt,...patch}));
 it("reads exact frozen historical snapshot, not newest; projection has no full snapshot or private author",async()=>{
  const t=query(tender),r=query({revision:3,snapshot});mock.from.mockReturnValueOnce(t).mockReturnValueOnce(r);
  const response=await GET(request());expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");
  const data=await response.json();expect(data.basis).toMatchObject({revision:3,zipSha:record.zip.sha256,total:42000,rows:[{id:"A",total:42000}]});
  expect(data.basis).not.toHaveProperty("recordedBy");expect(data.basis).not.toHaveProperty("snapshot");
  expect(t.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(t.eq).toHaveBeenCalledWith("id",tenderId);
  expect(r.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(r.eq).toHaveBeenCalledWith("tender_id",tenderId);expect(r.eq).toHaveBeenCalledWith("revision",3);expect(r.order).not.toHaveBeenCalled();
 });
 it("denies missing session/domain/case, not frozen revision, wrong stage or absent snapshot",async()=>{
  mock.user.mockResolvedValueOnce(null);expect((await GET(request())).status).toBe(401);expect(mock.from).not.toHaveBeenCalled();
  mock.access.mockResolvedValueOnce(false);expect((await GET(request())).status).toBe(403);expect(mock.from).not.toHaveBeenCalled();
  mock.from.mockReturnValueOnce(query(null));expect((await GET(request())).status).toBe(404);
  mock.from.mockReturnValueOnce(query(tender));expect((await GET(request({revision:"4"}))).status).toBe(404);
  mock.from.mockReturnValueOnce(query({...tender,status:"priced"}));expect((await GET(request())).status).toBe(409);
  mock.from.mockReturnValueOnce(query(tender)).mockReturnValueOnce(query(null));expect((await GET(request())).status).toBe(409);
 });
});

describe("organization book reserved metadata",()=>{
 it("rejects generic checklist overwrite",async()=>{
  mock.from.mockReturnValueOnce(query({id:tenderId,status:"formal",updated_at:"2026-12-26T12:00:00Z",formal_checklist:{organization_book:{schema:1,events:[]}}}));
  expect((await POST(post({action:"update",caseVersion:"2026-12-26T12:00:00Z",patch:{formal_checklist:{organization_book:true}}}))).status).toBe(400);
 });
});
it("preserves organization history during generic formal checklist changes",async()=>{
 const version="2026-12-26T12:00:00Z",book={schema:1,events:[]},row={id:tenderId,status:"formal",updated_at:version,formal_checklist:{organization_book:book,fit_scope:true}};
 const u={...query(row),update:vi.fn()};u.update.mockReturnValue(u);const insert=vi.fn().mockResolvedValue({data:null,error:null});
 mock.from.mockReturnValueOnce(query(row)).mockReturnValueOnce(u).mockReturnValueOnce({insert});
 expect((await POST(post({action:"update",caseVersion:version,patch:{formal_checklist:{fit_scope:false}}}))).status).toBe(200);
 expect(u.update).toHaveBeenCalledWith({formal_checklist:{fit_scope:false,organization_book:book}});
});


describe("TenderLoop detail history",()=>{
 it("requires exact company membership and validates pagination before reading the history table",async()=>{
  mock.membership.mockResolvedValueOnce(null);
  expect((await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=detail-history&kind=questions&page=1`))).status).toBe(403);
  expect(mock.service).not.toHaveBeenCalled();
  mock.from.mockReturnValueOnce(query({id:tenderId}));
  expect((await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=detail-history&kind=questions&page=301`))).status).toBe(400);
 });
 it("uses bounded stable pages scoped to workspace and tender instead of silently omitting questions",async()=>{
  const tender=query({id:tenderId});const history=query(null) as ReturnType<typeof query>&{range:ReturnType<typeof vi.fn>};
  history.range=vi.fn().mockResolvedValue({data:[{id:"q",title:"Pytanie",version:1}],count:151,error:null});
  mock.from.mockReturnValueOnce(tender).mockReturnValueOnce(history);
  const response=await GET(new Request(`${url}?workspaceId=${workspaceId}&tenderId=${tenderId}&format=detail-history&kind=questions&page=5`));
  expect(response.status).toBe(200);expect(history.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(history.eq).toHaveBeenCalledWith("tender_id",tenderId);expect(history.range).toHaveBeenCalledWith(150,179);expect(await response.json()).toMatchObject({total:151,page:5,size:30,hasMore:false,rows:[{id:"q"}]});
 });
});

describe("bounded exact revision controller",()=>{
 const endpoint=(revision:string)=>url+"?workspaceId="+workspaceId+"&tenderId="+tenderId+"&format=estimate-readiness&revision="+revision;
 it("reads only the latest scoped snapshot and returns only aggregate states",async()=>{
  const tender=query({id:tenderId,status:"detailed"}),latest=query({revision:2,created_at:"2026-12-27T15:00:00Z",snapshot:{...estimate,rows:[]}});
  mock.from.mockReturnValueOnce(tender).mockReturnValueOnce(latest);
  const r=await GET(new Request(endpoint("2")));expect(r.status).toBe(200);
  const data=await r.json();expect(data.readiness).toMatchObject({revision:2,status:"incomplete",variants:[{variant:"boq",directCost:null},{variant:"design",directCost:null},{variant:"full",directCost:null}]});
  expect(data.readiness.snapshot).toBeUndefined();expect(data.readiness.variants[0].rows).toBeUndefined();
  expect(latest.eq.mock.calls).toEqual([["workspace_id",workspaceId],["tender_id",tenderId]]);expect(latest.limit).toHaveBeenCalledWith(1);
 });
 it("refuses stale revision and early phases",async()=>{
  mock.from.mockReturnValueOnce(query({id:tenderId,status:"detailed"})).mockReturnValueOnce(query({revision:3,snapshot:estimate}));
  expect((await GET(new Request(endpoint("2")))).status).toBe(409);
  mock.from.mockClear();mock.from.mockReturnValueOnce(query({id:tenderId,status:"formal"}));
  expect((await GET(new Request(endpoint("2")))).status).toBe(409);expect(mock.from).toHaveBeenCalledTimes(1);
 });
 it("denies access before opening database",async()=>{
  mock.access.mockResolvedValue(false);
  expect((await GET(new Request(endpoint("2")))).status).toBe(403);expect(mock.service).not.toHaveBeenCalled();
 });
});

// Signed historical source adjustments are scoped to saved revisions; a negative
// row without evidence or its matching price basis must never reach INSERT.
it("persists the exact signed historical deduction and rejects invalid credits before insert", async()=>{
 const sourceFile="source.xlsx",sourceDate="2026-12-22",price_reference=sourceFile+"; "+sourceDate+"; historyczne",rates={material:2, labor_hours:0,equipment:0,transport:0,disposal:0,other:0};
 const base={id:"base",label:"Podbudowa 12 cm",unit:"m2",quantity:10,source:"boq",applies_to:["boq","design","full"],reference:"Pozycje, 1",...rates,material:10,pricing_state:"confirmed",price_reference};
 const adjustment={id:"credit",label:"Korekta grubości",unit:"m2",quantity:-20,source:"boq",applies_to:["boq","design","full"],reference:"Pozycje, 2",...rates,pricing_state:"confirmed",price_reference,historical_deduction:{version:1,sourceFile,sourceDate,sourceSha256:"a".repeat(64),sourceRow:2,baseRowId:"base",sourceReference:"Pozycje, 2",sourceQuantity:-20,sourceLaborRate:30,sourceLineCents:-4000,unit:"m2",rates}};
 const tender=query({id:tenderId,status:"detailed"}),latest=query(null),builder={insert:vi.fn(),select:vi.fn(),single:vi.fn().mockResolvedValue({data:{revision:1},error:null})};builder.insert.mockReturnValue(builder);builder.select.mockReturnValue(builder);
 mock.from.mockReturnValueOnce(tender).mockReturnValueOnce(latest).mockReturnValueOnce(builder);
 const data={...estimate,revision:0,rows:[base,adjustment]};
 const response=await POST(post({action:"saveEstimate",estimate:data}));
 expect(response.status).toBe(201);
 expect(builder.insert).toHaveBeenCalledWith(expect.objectContaining({workspace_id:workspaceId,tender_id:tenderId,revision:1,snapshot:expect.objectContaining({rows:[base,adjustment]})}));
 for(const row of [{...adjustment,historical_deduction:undefined},{...adjustment,quantity:-30}]){
  mock.from.mockClear();mock.from.mockReturnValueOnce(query({id:tenderId,status:"detailed"}));
  const result=await POST(post({action:"saveEstimate",estimate:{...data,rows:[base,row]}}));
  expect(result.status).toBe(400);expect(mock.from).toHaveBeenCalledExactlyOnceWith("tender_cases");
 }
});

describe("exact clarification source import",()=>{
 const sourceUrl="https://platformazakupowa.pl/file/get_new/"+"a".repeat(32)+".pdf",procedureUrl="https://ezamowienia.gov.pl/mp-client/search/list/ocds-148610-11111111-2222-3333-4444-555555555555",sourceProcedureUrl="https://platformazakupowa.pl/transakcja/123456",externalId="2026/BZP 00000001/01";
 const answer=(n:number)=>({number:n,excerpt:`PYTANIE NR ${n}\nCzy wykonać dany element?\nODPOWIEDŹ NA PYTANIE NR ${n}\nNależy wykonać.`,impact:"Sprawdzić koszty."});
 const source={format:"tenderloop-clarification-source-v1",reference:"TEST",externalId,procedureUrl,sourceProcedureUrl,sourceFile:"Odpowiedzi.pdf",sourceUrl,sourceSha256:"b".repeat(64),sourceDate:"2026-12-21",items:[answer(2),answer(6)]};
 function setup(existing:unknown[],doc=true){
  const tender=query({id:tenderId,status:"detailed",external_id:externalId,procedure_url:procedureUrl,updated_at:"2026-12-28T10:00:00Z"});
  const sourceDoc=query(null);sourceDoc.limit.mockResolvedValue({data:doc?[{id:eventId,version:1,source_url:sourceUrl}]:[],error:null});
  const events=query(null);events.limit.mockResolvedValue({data:existing,error:null});
  const insert=vi.fn().mockResolvedValue({data:null,error:null});
  const baseline=query({revision:2});
  mock.from.mockImplementation((table:string)=>table==="tender_cases"?tender:table==="tender_documents"?sourceDoc:table==="tender_events"?{...events,insert}:table==="tender_estimate_revisions"?baseline:undefined);
  return {events,sourceDoc,insert,baseline};
 }
 it("previews exact source and imports only fresh question with one atomic insert",async()=>{
  const existing=[{id:eventId,detail:{source_url:sourceProcedureUrl,excerpt:answer(6).excerpt}}],{insert,sourceDoc,events}=setup(existing);
  const preview=await POST(post({action:"previewClarificationSource",source}));expect(preview.status).toBe(200);const plan=await preview.json();expect(plan.plan.map((x:Record<string,unknown>)=>x.state)).toEqual(["new","existing"]);expect(insert).not.toHaveBeenCalled();
  expect(sourceDoc.eq).toHaveBeenCalledWith("source_url",sourceUrl);expect(events.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(events.eq).toHaveBeenCalledWith("tender_id",tenderId);
  const save=await POST(post({action:"saveClarificationSource",source,digest:plan.digest,confirmed:true}));expect(save.status).toBe(201);expect(await save.json()).toMatchObject({saved:1,existing:1});expect(insert).toHaveBeenCalledTimes(1);const rows=insert.mock.calls[0][0];expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({workspace_id:workspaceId,tender_id:tenderId,kind:"clarification_logged",detail:{source_question_number:2,source_sha256:source.sourceSha256,source_url:sourceUrl,baseline_revision:2,excerpt:answer(2).excerpt}});
  expect(rows[0].id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-5[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
 });
 it("refuses a stale preview, missing document and existing conflicts before writes",async()=>{
  const x=setup([]);let r=await POST(post({action:"saveClarificationSource",source,digest:"invalid",confirmed:true}));expect(r.status).toBe(409);expect(x.insert).not.toHaveBeenCalled();
  const y=setup([],false);r=await POST(post({action:"previewClarificationSource",source}));expect(r.status).toBe(409);expect(y.insert).not.toHaveBeenCalled();
  const z=setup([{id:eventId,detail:{source_url:sourceUrl,excerpt:answer(6).excerpt.replace("Należy wykonać.","Nie wykonywać.")}}]);r=await POST(post({action:"previewClarificationSource",source}));const plan=await r.json();expect(plan.plan[1].state).toBe("conflict");r=await POST(post({action:"saveClarificationSource",source,digest:plan.digest,confirmed:true}));expect(r.status).toBe(409);expect(z.insert).not.toHaveBeenCalled();
 });
});
