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
vi.mock("@/lib/auth", () => ({ getRequestUser: mock.user }));
vi.mock("@/lib/authorization", () => ({ hasDomainAccess: mock.access }));
vi.mock("@/lib/data/workspace", () => ({ getWorkspaceRoleForUser: mock.membership }));
vi.mock("@/lib/supabase/service", () => ({ createServiceSupabaseClient: mock.service }));
vi.mock("@/lib/tenders/estimates", () => import("../lib/tenders/estimates"));
vi.mock("@/lib/tenders/rate-history", () => import("../lib/tenders/rate-history"));
vi.mock("@/lib/tenders/worksite-set", () => import("../lib/tenders/worksite-set"));
vi.mock("@/lib/tenders/policy", () => import("../lib/tenders/policy"));
vi.mock("@/lib/tenders/offer-review", () => import("../lib/tenders/offer-review"));
vi.mock("@/lib/tenders/industries", () => import("../lib/tenders/industries"));
vi.mock("@/lib/tenders/tender-agenda", () => import("../lib/tenders/tender-agenda"));
vi.mock("@/lib/tenders/tender-index", () => import("../lib/tenders/tender-index"));
vi.mock("@/lib/tenders/regional-rotation", () => import("../lib/tenders/regional-rotation"));
vi.mock("@/lib/tenders/value", () => import("../lib/tenders/value"));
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
      limit: vi.fn().mockResolvedValue({ data, error }),
    };
    for (const step of [builder.select, builder.eq, builder.order, builder.gt, builder.in]) step.mockReturnValue(builder);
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
    for(const [action,level] of [["valueThresholds","admin"],["setTenderValue","write"]]){
      expect((await POST(post({action,thresholds,value:null}))).status).toBe(403);
      expect(mock.access).toHaveBeenLastCalledWith({workspaceId,userId:actor.id,domain:"investments",level});
    }
    expect(mock.service).not.toHaveBeenCalled();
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
    const settings=query(profile),runs=query(null);
    runs.limit.mockResolvedValueOnce({data:[],error:null});
    mock.from.mockReturnValueOnce(settings).mockReturnValueOnce(runs);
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
