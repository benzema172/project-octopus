import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import { read } from "xlsx";
import { GET, POST } from "../app/api/company/tenders/route";
import {GET as getProjectLinks,POST as postProjectLink} from "../app/api/company/tenders/project-links/route";
import {drawingEstimateIndex} from "../lib/tenders/drawing-estimate-links";
import {collectLocalDocumentPassages} from "../lib/tenders/local-document-semantic";
import {projectDocumentKey,drawingLinkSource,excerptLinkSource,linkRow,PROJECT_LINK_KIND,PROJECT_UNLINK_KIND} from "../lib/tenders/reviewed-project-links";
import { calculateEstimates } from "../lib/tenders/estimates";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/tenders/market-comparison", () => import("../lib/tenders/market-comparison"));
vi.mock("@/lib/tenders/market-portfolio", () => import("../lib/tenders/market-portfolio"));
vi.mock("@/lib/tenders/preparation-tasks",()=>import("../lib/tenders/preparation-tasks"));
vi.mock("@/lib/tenders/buyer-history", () => import("../lib/tenders/buyer-history"));
vi.mock("@/lib/auth", () => ({ getRequestUser: async () => ({ id: "30000000-0000-4000-8000-000000000001" }) }));
vi.mock("@/lib/authorization", () => ({ hasDomainAccess: async () => true }));
vi.mock("@/lib/data/workspace", () => ({ getWorkspaceRoleForUser: async () => "owner" }));
vi.mock("@/lib/supabase/service", () => ({ createServiceSupabaseClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/tenders/drawing-estimate-links",()=>import("../lib/tenders/drawing-estimate-links"));
vi.mock("@/lib/tenders/local-document-semantic",()=>import("../lib/tenders/local-document-semantic"));
vi.mock("@/lib/tenders/reviewed-project-links",()=>import("../lib/tenders/reviewed-project-links"));
vi.mock("@/lib/tenders/market-observation",()=>import("../lib/tenders/market-observation"));
vi.mock("@/lib/tenders/estimates", () => import("../lib/tenders/estimates"));
vi.mock("@/lib/tenders/rate-history", () => import("../lib/tenders/rate-history"));
vi.mock("@/lib/tenders/worksite-set", () => import("../lib/tenders/worksite-set"));
vi.mock("@/lib/tenders/tender-index", () => import("../lib/tenders/tender-index"));
vi.mock("@/lib/tenders/tender-agenda", () => import("../lib/tenders/tender-agenda"));
vi.mock("@/lib/tenders/regional-rotation", () => import("../lib/tenders/regional-rotation"));
vi.mock("@/lib/tenders/policy", () => import("../lib/tenders/policy"));
vi.mock("@/lib/tenders/wagrowiec-source-scope", () => import("../lib/tenders/wagrowiec-source-scope"));
vi.mock("@/lib/tenders/offer-review", () => import("../lib/tenders/offer-review"));
vi.mock("@/lib/tenders/industries", () => import("../lib/tenders/industries"));
vi.mock("@/lib/tenders/value", () => import("../lib/tenders/value"));
vi.mock("@/lib/tenders/planned-value", () => import("../lib/tenders/planned-value"));
vi.mock("@/lib/tenders/qualification-matrix", () => import("../lib/tenders/qualification-matrix"));
vi.mock("@/lib/tenders/bzp-regions", () => import("../lib/tenders/bzp-regions"));
vi.mock("@/lib/tenders/estimate-workbook", () => import("../lib/tenders/estimate-workbook"));
vi.mock("@/lib/tenders/questions", () => ({ draftTenderQuestions: vi.fn() }));
vi.mock("@/lib/tenders/run-scan", async () => {const {defaults}=await import("../lib/tenders/policy");return {emptyScanSettings:(workspace_id:string)=>({...defaults,workspace_id}),runTenderScan:vi.fn()};});

type Row = Record<string, unknown>;

/** Local-only PostgREST builder adapter; executes real SQL and constraints in PGlite.
 * This intentionally covers only the query methods used in the workflow, not HTTP/auth. */
class LocalQuery {
  columns = "*";
  exactCount=false;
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
  select(columns: string,options?:{count?:string}) { this.columns = columns;this.exactCount=options?.count==="exact"; return this; }
  eq(key: string, value: unknown) { this.predicates.push(key + "=" + this.bind(value)); return this; }
  ilike(key: string, value: unknown) { this.predicates.push(key + " ILIKE " + this.bind(value)); return this; }
  neq(key: string, value: unknown) { this.predicates.push(key + "<>" + this.bind(value)); return this; }
  gt(key: string, value: unknown) { this.predicates.push(key + ">" + this.bind(value)); return this; }
  in(key: string, values: unknown[]) {
    const field = key === "detail->>event_id" ? "(detail->>'event_id')" : key;
    this.predicates.push(field + " IN (" + values.map(value => this.bind(value)).join(",") + ")");
    return this;
  }
  not(key:string,operator:string,raw:string){
    if(key!=="kind"||operator!=="in"||!/^\([a-z0-9_,]+\)$/.test(raw))throw Error("Unsupported negation");
    this.predicates.push(key+" NOT IN ("+raw.slice(1,-1).split(",").map(value=>this.bind(value)).join(",")+")");return this;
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
      const rows=JSON.parse(JSON.stringify(result.rows));
      const count=this.exactCount&&this.operation==="select"?Number((await this.db.query<{n:string}>("SELECT count(*) AS n FROM public."+this.table+where,this.values)).rows[0].n):null;
      return { data: single ? rows[0] ?? null : rows, error: null,count };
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
    for (const file of ["20261221200000_tenderloop.sql", "20261221203000_tenderloop_estimate_revisions.sql", "20261222090000_tenderloop_search_profile.sql", "20261222200000_tenderloop_market_comparison.sql", "20261222210000_tenderloop_value.sql", "20261222211500_tenderloop_geolocation_review.sql", "20261222213000_tenderloop_worksite_address.sql", "20261222220000_tenderloop_multiple_worksites.sql", "20261223004000_tenderloop_planned_value.sql", "20261223012000_tenderloop_multi_planned_value.sql"]) {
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
    const notice={url:"https://bazakonkurencyjnosci.funduszeeuropejskie.gov.pl/ogloszenia/123456",title:"Budowa kanalizacji sanitarnej",buyer:"Syntetyczny nabywca",reference:"BK-fixture",place:"Łekno, powiat wągrowiecki",deadline:"2099-01-11T09:00",evidence:"Syntetyczna karta; Łekno, termin 11.01.2099 09:00.",confirmSource:true};
    const bk=await post("reviewBkNotice",{notice},200);
    await post("importBkNotice",{notice,digest:"stale"},409);
    expect((await db.query("select id from tender_cases where external_id='bk:123456'")).rows).toHaveLength(0);
    const imported=await post("importBkNotice",{notice,digest:bk.review.digest},201);
    expect(imported.tender).toMatchObject({source:"manual",external_id:"bk:123456",status:"new",source_url:notice.url});
    expect((await post("reviewBkNotice",{notice:{...notice,url:notice.url+"/"}},409)).existingId).toBe(imported.tender.id);
    expect((await post("reviewBkNotice",{notice:{...notice,url:notice.url.replace("123456","123457")}},409)).existingId).toBe(imported.tender.id);
    expect((await db.query("select id from tender_events where tender_id=$1 and kind='case_created'",[imported.tender.id])).rows).toHaveLength(1);
    const platform={...notice,provider:"oneplace",reference:"ONE-fixture",url:"https://oneplace.marketplanet.pl/pl/zapytania-ofertowe-przetargi/-/rfp/view/1234567/fixture"};
    const pReview=await post("reviewPlatformNotice",{notice:platform},200);
    await post("importPlatformNotice",{notice:platform,digest:"stale"},409);
    expect((await db.query("select id from tender_cases where external_id='oneplace:1234567'")).rows).toHaveLength(0);
    const pImport=await post("importPlatformNotice",{notice:platform,digest:pReview.review.digest},201);
    expect(pImport.tender).toMatchObject({source:"manual",external_id:"oneplace:1234567",status:"new"});
    expect((await post("reviewPlatformNotice",{notice:{...platform,reference:"different",buyer:"different",url:platform.url.replace("/pl/","/en/").replace("fixture","alternate")}},409)).existingId).toBe(pImport.tender.id);
    // Existing legacy BZP/source URL exact platform ID also blocks importing different title/reference.
    const manualLegacy=await post("create",{tender:{title:"Budowa wodociągu",procedure_url:"https://e-propublico.pl/Ogloszenia/Details/F4B1720E-DD15-4B21-9E21-1A4FF4E5F65B"}},201);
    const pro={...platform,provider:"propublico",reference:"PRO-fixture",url:"https://e-propublico.pl/Ogloszenia/Details/f4b1720e-dd15-4b21-9e21-1a4ff4e5f65b"};
    expect((await post("reviewPlatformNotice",{notice:pro},409)).existingId).toBe(manualLegacy.tender.id);
    const matrixRows=Object.fromEntries(["references","permissions","insurance","personnel","wadium"].map(key=>[key,{requirement:"",source:"",companyEvidence:"",decision:"unknown"}]));
    matrixRows.references={requirement:"Dwie roboty",source:"SWZ pkt 5.2",companyEvidence:"Dwa odnotowane protokoły",decision:"met"};
    await post("saveQualificationMatrix",{rows:matrixRows,caseVersion:"stale"},409);
    const validCase=await post("update",{patch:{formal_checklist:{fit_references:true}}},200);
    const matrix=await post("saveQualificationMatrix",{rows:matrixRows,caseVersion:new Date(validCase.tender.updated_at).toISOString()},200);
    expect(matrix.tender.formal_checklist).toMatchObject({fit_references:true,qualification_matrix:{rows:{references:matrixRows.references}}});
    const edited=await post("update",{patch:{formal_checklist:{fit_references:true,scope:true}}},200);
    expect(edited.tender.formal_checklist.qualification_matrix.rows.references).toEqual(matrixRows.references);
    await post("savePreparationTask",{caseVersion:"stale",taskId:"formal",taskStatus:"done"},409);
    const preparation=await post("savePreparationTask",{caseVersion:new Date(edited.tender.updated_at).toISOString(),taskId:"formal",taskStatus:"done"},200);
    expect(preparation.tender.formal_checklist.preparation_tasks.formal).toMatchObject({status:"done",anchor:null});
    await post("update",{patch:{formal_checklist:{scope:true,fit_references:true}}},200);
    expect((await (await get()).json()).tender.formal_checklist).toMatchObject({scope:true,fit_references:true,qualification_matrix:{rows:{references:matrixRows.references}},preparation_tasks:{formal:{status:"done"}}});
    await post("update",{patch:{formal_checklist:{preparation_tasks:true}}},400);

    const versionNow=async()=>((await (await get()).json()).tender.updated_at);
    const confirmedValue={amount_pln:500000,basis:"net",kind:"official_estimate",source_url:"https://example.test/notice",evidence:"Syntetyczny dokument: punkt 4",confirmed:true};
    await post("setTenderValue",{caseVersion:await versionNow(),value:{...confirmedValue,confirmed:false}},400);
    await post("setTenderValue",{caseVersion:await versionNow(),value:{...confirmedValue,kind:"buyer_budget",basis:"gross"}},400);
    const valued=await post("setTenderValue",{caseVersion:await versionNow(),value:confirmedValue},200);
    expect(valued.tender).toMatchObject({status:"new",value_basis:"net",value_kind:"official_estimate"});
    expect(Number(valued.tender.value_pln)).toBe(500000);
    // Cross-tenant ID cannot mutate or disclose the row, even with access to that tenant.
    const valueOther="10000000-0000-4000-8000-000000000002";
    await db.exec("reset role");await db.query("insert into public.workspaces values ($1)",[valueOther]);await db.exec("set role service_role");
    await post("setTenderValue",{workspaceId:valueOther,value:{...confirmedValue,amount_pln:1}},404);
    expect((await get()).status).toBe(200);
    const listed=await GET(new Request(endpoint+"?workspaceId="+workspaceId));
    expect(listed.status).toBe(200);expect((await listed.json()).tenders).toEqual(expect.arrayContaining([expect.objectContaining({id:tenderId,value_tier:"$"})]));
    const cleared=await post("setTenderValue",{caseVersion:await versionNow(),value:null},200);
    expect(cleared.tender).toMatchObject({status:"new",value_pln:null,value_basis:null,value_kind:null,value_source_url:null,value_evidence:null,value_recorded_at:null});
    const valueEvents=await db.query("select kind,detail from public.tender_events where tender_id=$1 and kind='tender_value_changed' order by created_at",[tenderId]);
    expect(valueEvents.rows).toHaveLength(2);

    const point=(label:string,simc:string,latitude:number,longitude:number)=>({label,simc,latitude,longitude,accuracy_km:5,registry:"GUGiK PRNG 2026-12-22; SIMC "+simc,source:"miejsce wskazane w ogłoszeniu"});
    const verifiedSites={completeness:"complete",expected_count:2,points:[point("Zielonka","0590131",52.555,17.11167),point("Potasze","0581965",52.5225,17.01889)],unresolved:[]};
    await db.query("update public.tender_cases set worksite_set=$1::jsonb, location_review_status='multi_site' where id=$2",[JSON.stringify(verifiedSites),tenderId]);
    for(const invalid of [{...verifiedSites,expected_count:3},{...verifiedSites,points:[verifiedSites.points[0],verifiedSites.points[0]]},{...verifiedSites,points:[{...verifiedSites.points[0],latitude:999},verifiedSites.points[1]]},{...verifiedSites,private:"unexpected"}])await expect(db.query("update public.tender_cases set worksite_set=$1::jsonb where id=$2",[JSON.stringify(invalid),tenderId])).rejects.toThrow();
    await expect(db.query("update public.tender_cases set latitude=52.5,longitude=17.1 where id=$1",[tenderId])).rejects.toThrow();
    const siteDetail=await (await get()).json();
    expect(siteDetail.tender).toMatchObject({worksite_set:verifiedSites,worksite_range:"all_inside",latitude:null,longitude:null,worksite_point_ranges:[expect.objectContaining({range:"inside"}),expect.objectContaining({range:"inside"})]});
    const siteList=await (await GET(new Request(endpoint+"?workspaceId="+workspaceId))).json();
    expect(siteList.tenders).toEqual(expect.arrayContaining([expect.objectContaining({worksite_range:"all_inside",worksite_set:verifiedSites})]));
    await db.exec("reset role; set role authenticated;");
    await expect(db.query("select worksite_set from public.tender_cases where id=$1",[tenderId])).rejects.toThrow();
    await db.exec("reset role; set role service_role;");
    const publicAddress={city:"Poznań",street:"Zamenhofa",number:"142",simcs:["0969400"],source:"opis przedmiotu zamówienia"};
    await db.query("update public.tender_cases set location_review_address=$1::jsonb where id=$2",[JSON.stringify(publicAddress),tenderId]);
    for(const invalid of [{...publicAddress,private:"unexpected"},{...publicAddress,simcs:["not-simc"]},{...publicAddress,source:"buyer address"}]){
      await expect(db.query("update public.tender_cases set location_review_address=$1::jsonb where id=$2",[JSON.stringify(invalid),tenderId])).rejects.toThrow();
    }
    await post("verifyLocation",{caseVersion:await versionNow(),location:{work_location:"Syntetyczny adres robót",latitude:52.81,longitude:17.2,source_url:"https://example.test/plan",accuracy_km:0,confirmed:false}},400);
    await post("verifyLocation",{caseVersion:await versionNow(),location:{work_location:"Syntetyczny adres robót",latitude:52.81,longitude:17.2,source_url:"https://example.test/plan",accuracy_km:0,confirmed:true}},409);
    const correction=await post("update",{patch:{work_location:"Skorygowane jedno miejsce robót"}},200);
    expect(correction.tender).toMatchObject({worksite_set:null,location_review_status:"pending"});
    const pin=await post("verifyLocation",{caseVersion:await versionNow(),location:{work_location:"Syntetyczny adres robót",latitude:52.81,longitude:17.2,source_url:"https://example.test/plan",accuracy_km:0,confirmed:true}},200);
    expect(pin.tender).toMatchObject({status:"new",latitude:52.81,longitude:17.2,location_review_status:"located",location_review_source:"ręczna weryfikacja użytkownika",location_review_address:null,worksite_set:null});expect(Number(pin.tender.location_accuracy_km)).toBe(0);
    const changed=await post("update",{patch:{work_location:"Zmieniona lokalizacja"}},200);
    expect(changed.tender).toMatchObject({latitude:null,longitude:null,distance_km:null,location_review_status:"pending",location_review_source:"ręczna edycja użytkownika"});
    await post("update", { patch: { status: "formal" } }, 200);
    await post("saveEstimate", { estimate: { rows: [] } }, 409);
    await post("update", { patch: { status: "detailed" } }, 200);
    await post("update", { patch: { status: "priced" } }, 409);
    const rows = [
      { id: "P1", label: "Rurociąg 10 m", source: "boq", applies_to: ["boq"], quantity: 10, reference: "Przedmiar 1", full_scope_note:"Zastąpiono obmiarem z projektu D1" },
      { id: "D1", label: "Rurociąg 12 m", source: "design", applies_to: ["design", "full"], quantity: 12, reference: "Projekt S1" },
      { id: "U1", label: "Wynajem pompy", source: "added", applies_to: ["full"], quantity: 1, reference: "Założenie do potwierdzenia", equipment: 200 },
    ].map(row => ({ unit: "m", material: 100, labor_hours: 1, equipment: 0, transport: 0, disposal: 0, other: 0, ...row }));
    const first = { rows, labor_rate: 30, overhead: 0, profit: 0, revision: 0,scope_checks:{sanitary_test:{state:"included",note:"Syntetyczna próba rozliczona w D1",row_ids:["D1"]}} };
    const saved = await post("saveEstimate", { estimate: first }, 201);
    expect(saved.revision).toBe(1);
    // Actual private metadata relation and quote in the migrated PostgreSQL fixture.
    await post("document",{document:{title:"Projekt syntetyczny.pdf",content_excerpt:"Rurociąg 12 m według projektu S1."}},201);
    const card1=await (await get()).json(),estimate1=await (await get("estimate")).json();
    const row1=drawingEstimateIndex(estimate1.estimates).rows.find(r=>r.id==="D1")!;
    const docKey=projectDocumentKey(card1.documents)!;
    const source1=drawingLinkSource({name:"Rzut syntetyczny.pdf",sha256:"a".repeat(64),page:1,total:2,geometry:{originalWidth:500,originalHeight:250,width:1000,height:500}},{text:"Rurociąg 12 m",start:0,end:13,x:10,y:15,w:100,h:20});
    const linkEndpoint=endpoint+"/project-links",linkProposal={revision:1,documentKey:docKey,row:linkRow(row1),source:source1,confirmed:true};
    async function linkPost(b:Row){const response=await postProjectLink(new Request(linkEndpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspaceId,tenderId,...b})}));const body=await response.json();expect(response.status,JSON.stringify(body)).toBe(200);return body;}
    async function linkGet(){const response=await getProjectLinks(new Request(linkEndpoint+"?workspaceId="+workspaceId+"&tenderId="+tenderId));expect(response.status).toBe(200);return response.json();}
    const edge=await linkPost({action:"review",proposal:linkProposal});
    expect((await linkPost({action:"review",proposal:linkProposal})).duplicate).toBe(true);
    const cite=excerptLinkSource(collectLocalDocumentPassages(card1.documents).passages[0]);
    const edge2=await linkPost({action:"review",proposal:{...linkProposal,source:cite}});
    expect((await linkGet()).links).toEqual(expect.arrayContaining([expect.objectContaining({id:edge.id,status:"current"}),expect.objectContaining({id:edge2.id,status:"current"})]));
    expect((await db.query("SELECT id FROM tender_events WHERE tender_id=$1 AND kind=$2",[tenderId,PROJECT_LINK_KIND])).rows).toHaveLength(2);
    expect((await (await get()).json()).events.every((e:Row)=>e.kind!==PROJECT_LINK_KIND&&e.kind!==PROJECT_UNLINK_KIND)).toBe(true);
    await linkPost({action:"revoke",targetId:edge.id,confirmed:true});
    expect((await linkGet()).links).toHaveLength(1);
    const newEdge=await linkPost({action:"review",proposal:linkProposal});
    expect(newEdge.id).not.toBe(edge.id);expect((await linkGet()).links).toEqual(expect.arrayContaining([expect.objectContaining({id:newEdge.id,generation:2,status:"current"})]));

    await post("freezeHypotheticalPrice",{benchmark:{revision:1,overhead:0,profit:20,vatRate:23}},409);
    await post("update",{patch:{offer_deadline:new Date(Date.now()+3600000).toISOString()}},200);
    await post("freezeHypotheticalPrice",{benchmark:{revision:1,overhead:0,profit:20,vatRate:23}},201);
    await post("freezeHypotheticalPrice",{benchmark:{revision:1,overhead:0,profit:30,vatRate:23}},409);
    const frozen=(await (await get("market-comparison")).json()).benchmark;
    expect(frozen.detail).toMatchObject({directCost:1890,net:2268,gross:2789.64,not_submitted:true,estimateRevision:1});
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
    const equipment_plan={version:1,quantity:1,unit:"m",groups:[{label:"Pompa testowa",count:2,periodUnit:"day",periods:5,rate:20,operatorMode:"elsewhere",operatorCost:0,fuelMode:"included",fuelCost:0,source:"Syntetyczna stawka; operator w robociźnie"}],mobilization:0,mobilizationNote:"W stawce testowej",reviewed:true};
    const transport_plan={version:1,quantity:1,unit:"m",material:"Materiał testowy",volume:1,swell:1,density:1,billing:"included",capacity:null,payload:null,loadedKm:null,returnKm:null,rate:0,tollsPerTrip:0,loadingMode:"included",loadingCost:0,disposalMode:"not_needed",disposalRate:0,route:"Dostawa w koszcie materiału",source:"Fixture",disposalSource:"Brak urobku",reviewed:true};
    const soil_balance={version:1,quantity:1,unit:"m",bank:1,unsuitable:0,reuseBank:1,retainBank:0,reuseCompactedRatio:1,fillCompacted:1,importLooseFactor:1,exportSwell:1,exportRowId:null,exportMode:"none",importRowId:null,importBasis:"none",source:"Test",allocationNote:"Pełne wykorzystanie na miejscu",reviewed:true};
    const dewatering_plan={version:1,quantity:10,unit:"m",zone:"Test A",kind:"groundwater",options:[{method:"pump",label:"Test",suitability:"confirmed",technicalEvidence:"Test",source:"Koszty najmu ujęte osobno w syntetycznym teście",count:1,periodUnit:"day",periods:1,rate:0,installationHours:0,operationHours:10,removalHours:0,installationService:0,operatorService:0,removalService:0,energy:0,mobilization:0,monitoring:0,discharge:0,additional:0}],selected:0,reviewed:true};
    const material_purchase_basis={version:1,material:"Rurociąg 12 m",unit:"m",quantity:15,unitPriceNet:100,transport:0,date:"2026-01-02",delivery:"included",deliveryNote:"Syntetyczna dostawa zawarta w cenie",reviewed:true};
    const second = { ...first, revision: 1, rows: rows.map(row => row.id === "D1" ? { ...row, quantity: 15,material_purchase_basis } : row.id==="U1"?{...row,equipment_plan,transport_plan,soil_balance}:row.id==="P1"?{...row,dewatering_plan}:row) };
    await post("saveEstimate",{estimate:{...second,rows:second.rows.map(row=>row.id==="P1"?{...row,labor_hours:2}:row)}},400);
    await post("saveEstimate",{estimate:{...second,rows:second.rows.map(row=>row.id==="U1"?{...row,soil_balance:{...soil_balance,reuseBank:2}}:row)}},400);
    await post("saveEstimate",{estimate:{...second,rows:second.rows.map(row=>row.id==="U1"?{...row,disposal:1}:row)}},400);
    await post("saveEstimate",{estimate:{...second,rows:second.rows.map(row=>row.id==="U1"?{...row,equipment:201}:row)}},400);
    await post("saveEstimate",{estimate:{...second,rows:second.rows.map(row=>row.id==="D1"?{...row,material:101}:row)}},400);
    await post("saveEstimate",{estimate:{...second,rows:second.rows.map(row=>row.id==="D1"?{...row,material_purchase_basis:{...material_purchase_basis,invoiceNumber:"PRIVATE"}}:row)}},400);
    expect((await post("saveEstimate", { estimate: second }, 201)).revision).toBe(2);
    expect((await linkGet()).links.every((l:Row)=>l.status==="stale")).toBe(true);
    await post("resolveClarification", { eventId, resolution: "Zmieniono obmiar", affectsEstimate: true, revision: 2 }, 200);
    await post("resolveClarification", { eventId, resolution: "Powtórzenie", affectsEstimate: true, revision: 2 }, 409);
    detail = await (await get()).json();
    expect(detail.pendingClarifications).toHaveLength(0);
    await post("update", { patch: { status: "priced" } }, 200);
    const cost = await (await get("estimate")).json();
    expect(cost.estimates.revision).toBe(2);
    expect(cost.estimates.rows.find((row:{id:string})=>row.id==="D1").material_purchase_basis).toEqual(material_purchase_basis);
    expect(cost.estimates.rows.find((row:{id:string})=>row.id==="U1").equipment_plan).toEqual(equipment_plan);
    expect(cost.estimates.rows.find((row:{id:string})=>row.id==="U1").transport_plan).toEqual(transport_plan);
    expect(cost.estimates.rows.find((row:{id:string})=>row.id==="U1").soil_balance).toEqual(soil_balance);
    expect(cost.estimates.rows.find((row:{id:string})=>row.id==="P1").dewatering_plan).toEqual(dewatering_plan);
    expect(cost.previousEstimate.revision).toBe(1);
    expect(calculateEstimates(cost.estimates).variants.full.directCost).toBe(2280);
    expect(calculateEstimates(cost.previousEstimate).variants.full.directCost).toBe(1890);
    await post("update",{patch:{offer_deadline:new Date(Date.now()-3600000).toISOString()}},200);
    const publishedAt=new Date(Date.now()-60000).toISOString();
    await post("logMarketOpening",{observation:{sourceUrl:"https://example.test/actual",publishedAt,budgetGross:3000,offers:[{bidder:"Test A",gross:2000},{bidder:"Test B",gross:3000}]}},201);
    await post("logMarketAward",{observation:{sourceUrl:"https://example.test/award",publishedAt,outcome:"selected",bidder:"Test B",gross:3000}},201);
    await post("logMarketOpening",{observation:{sourceUrl:"https://example.test/actual",publishedAt,budgetGross:3000,offers:[{bidder:"Test B",gross:3000},{bidder:"Test A",gross:2000}]}},200);
    const market=await (await get("market-comparison")).json();
    expect(market.benchmark).toEqual(frozen);
    expect(market.learning.status).toBe("retrospective"); // fixture moved the deadline and published a result before the freeze timestamp
    expect(market.learningCostBasis).toMatchObject({revision:1,directCost:1890,cost:{material:1300,labor:390,equipment:200,transport:0,disposal:0}});
    expect(market.opening.detail.offers).toHaveLength(2);
    expect(market.opening.detail).toMatchObject({publishedAt,firstSeenAt:expect.any(String),notificationAt:null,revision:expect.stringMatching(/^[a-f0-9]{64}$/)});
    expect(Number((await db.query<{n:string}>("select count(*) n from public.tender_events where kind='market_opening_logged'")).rows[0].n)).toBe(1);
    expect(market.award.detail).toMatchObject({bidder:"Test B",gross:3000});
    const pdfEvidence={reference:"ZP.TEST.1",procedureUrl:"https://platformazakupowa.pl/transakcja/111",sha256:"a".repeat(64),reviewed:true};
    const revisedObservation={sourceUrl:"https://example.test/actual",publishedAt,budgetGross:3000,offers:[{bidder:"Test A",gross:1999},{bidder:"Test B",gross:3000}],pdfEvidence};
    await post("logMarketOpening",{observation:revisedObservation},400); // wrong case
    await post("update",{patch:{reference:"ZP.TEST.1",procedure_url:pdfEvidence.procedureUrl}},200);
    await post("logMarketOpening",{observation:{...revisedObservation,pdfEvidence:{...pdfEvidence,reviewed:false}}},400);
    await post("logMarketOpening",{observation:revisedObservation},201);
    await post("logMarketOpening",{observation:revisedObservation},200);
    expect(Number((await db.query<{n:string}>("select count(*) n from public.tender_events where kind='market_opening_logged'")).rows[0].n)).toBe(2);
    const revisedMarket=await (await get("market-comparison")).json();expect(revisedMarket.opening.detail).toMatchObject({pdfEvidence,offers:revisedObservation.offers,notificationAt:null});
    expect(revisedMarket.benchmark).toEqual(frozen);
    const historicAt=new Date(Date.parse(publishedAt)-60000).toISOString();
    await post("logMarketOpening",{observation:{...revisedObservation,publishedAt:historicAt,offers:[{bidder:"Test A",gross:1900}]}},201);
    await post("logMarketAward",{observation:{sourceUrl:"https://example.test/award-old",publishedAt:historicAt,outcome:"cancelled",note:"Starszy komunikat"}},201);
    const chronological=await (await get("market-comparison")).json();
    expect(chronological.opening.id).toBe(revisedMarket.opening.id);
    expect(chronological.award.id).toBe(market.award.id);
    expect(chronological.history.opening).toHaveLength(3);
    expect(chronological.history.opening[0]).toMatchObject({current:false,publishedAt:historicAt});
    expect(chronological.benchmark).toEqual(frozen);


    const response = await get("xlsx");
    expect(response.status).toBe(200);
    const book = read(await response.arrayBuffer(), { type: "array" });
    expect(book.Sheets.Podsumowanie.D3.v).toBe(2);
    expect(book.Sheets["Braki i zakres"]).toBeDefined();
    // A user must explicitly return to detailed before recording an unpriced revision.
    const unpriced = {...second, revision:2, rows:second.rows.map(row => row.id==="U1"?{...row, pricing_state:"pending", document_revision:"R2", price_reference:"Zapytanie w toku"}:row)};
    await post("saveEstimate",{estimate:unpriced},409);
    await post("update",{patch:{status:"detailed"}},200);
    expect((await post("saveEstimate",{estimate:unpriced},201)).revision).toBe(3);
    const pending = await (await get("estimate")).json();
    expect(pending.estimates.rows.find((row: Row)=>row.id==="U1")).toMatchObject({pricing_state:"pending",document_revision:"R2",price_reference:"Zapytanie w toku"});
    expect(calculateEstimates(pending.estimates).variants.full.total).toBeNull();
    await post("update",{patch:{status:"priced"}},409);
    const confirmed={...unpriced,revision:3,rows:unpriced.rows.map(row=>row.id==="U1"?{...row,pricing_state:"confirmed"}:row)};
    expect((await post("saveEstimate",{estimate:confirmed},201)).revision).toBe(4);
    await post("update",{patch:{status:"priced"}},200);
    await post("update",{patch:{status:"detailed"}},200);
    const missingCheck={...confirmed,revision:4,scope_checks:{}};
    expect((await post("saveEstimate",{estimate:missingCheck},201)).revision).toBe(5);
    await post("update",{patch:{status:"priced"}},409);
    const checkedScope={...confirmed,revision:5};
    expect((await post("saveEstimate",{estimate:checkedScope},201)).revision).toBe(6);
    await post("update",{patch:{status:"priced"}},200);
    // Actual SQL verifies same-workspace history isolation.
    const other="10000000-0000-4000-8000-000000000033",foreign="10000000-0000-4000-8000-000000000044",foreignWorkspace="10000000-0000-4000-8000-000000000099";
    await db.exec("reset role");await db.query("insert into public.workspaces(id) values($1)",[foreignWorkspace]);await db.exec("set role service_role");
    await db.query("insert into public.tender_cases(id,workspace_id,title,source,external_id,status) values($1,$2,'Syntetyczna historia','manual','other','detailed'),($3,$4,'Obca firma','manual','foreign','detailed')",[other,workspaceId,foreign,foreignWorkspace]);
    const referenceRow={...rows[0],label:"Rura PE 110",pricing_state:"confirmed",price_reference:"Syntetyczna oferta 01.12"};
    const snapshot={rows:[referenceRow],labor_rate:29,overhead:0,profit:0};
    await db.query("insert into public.tender_estimate_revisions(workspace_id,tender_id,revision,snapshot,author_id) values($1,$2,1,$3,$4),($5,$6,1,$7,$4)",[workspaceId,other,JSON.stringify(snapshot),"30000000-0000-4000-8000-000000000001",foreignWorkspace,foreign,JSON.stringify({...snapshot,rows:[{...referenceRow,material:999999}]})]);
    const history=await GET(new Request(endpoint+"?"+new URLSearchParams({workspaceId,tenderId,format:"rate-history",label:"Rura PE 110",unit:"m"})));
    expect(history.status).toBe(200);
    expect((await history.json()).rates).toEqual([expect.objectContaining({tenderId:other,tenderTitle:"Syntetyczna historia",material:100,previousLaborRate:29})]);
    await post("update",{patch:{status:"submitted"}},400);
    const review=Object.fromEntries(["documents","qualifications","price","security","signatures","platform"].map(key=>[key,{decision:"checked",note:"Syntetyczny dokument"}]));
    const card=await (await get()).json();
    const record={review,revision:6,caseVersion:card.tender.updated_at,receipt:"Syntetyczne potwierdzenie platformy",submittedAt:"2026-01-01T10:00:00Z"};
    await post("update",{patch:{status:"submitted"},offerRecord:{...record,revision:5}},409);
    await post("update",{patch:{status:"submitted"},offerRecord:{...record,caseVersion:"stara karta"}},409);
    await post("update",{patch:{status:"submitted"},offerRecord:record},200);
    const submitted=await (await get()).json();
    expect(submitted.tender.formal_checklist.offer_record).toMatchObject({revision:6,receipt:record.receipt,review});
    await post("update",{patch:{formal_checklist:{scope:true}}},200);
    expect((await (await get()).json()).tender.formal_checklist.offer_record.receipt).toBe(record.receipt);
    const beforeArchive=(await (await get()).json()).tender;
    await post("update",{caseVersion:"stara karta",patch:{status:"archived"}},409);
    await post("update",{caseVersion:beforeArchive.updated_at,patch:{status:"archived"}},200);
    await post("update",{patch:{status:"observed"}},409);
    expect((await (await get()).json()).tender.formal_checklist.offer_record.receipt).toBe(record.receipt);

  } finally { await db.close(); }
}, 30_000);
