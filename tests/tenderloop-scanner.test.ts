import { describe, expect, it, vi } from "vitest";
import { fetchTenderFeeds,localityPriority,extractBzpWorksite } from "../lib/tenders/scanner";

const now = new Date("2025-12-03T19:00:00Z");
const reference = "ocds-148610-12345678-2222-3333-4444-123456789abc";
const bzpRow = (overrides = {}) => ({
  noticeType: "ContractNotice",
  noticeNumber: "2025/BZP 00512345/01",
  tenderId: reference,
  objectId: "cursor1",
  orderObject: "Przebudowa instalacji wentylacji w Rogoźnie, powiat obornicki",
  organizationName: "Zamawiający z Poznania",
  organizationCity: "Poznań",
  publicationDate: "2025-12-03T09:30:01.1234567Z",
  submittingOffersDate: "2025-12-12T08:00:00Z",
  cpvCode: "45331210-1 (Wentylacja), 45310000-3 (Instalacje)",
  ...overrides,
});
const typed = (stub: ReturnType<typeof vi.fn>) => stub as unknown as typeof fetch;

describe("TenderLoop official scanner", () => {
  it("uses single explicit worksite plot and commune to resolve two same-inflection registry localities, not a buyer address",()=>{
    const title="Rozbudowa stacji uzdatniania wody w Jabłkowie",phrase="Prace przewiduje się na terenie dz. nr ewid. 77/10 w m. Jabłkowo, gmina Skoki, zatwierdzone decyzją.";
    const scope=(body:string)=>`<p>1.5.2.) Miejscowość: Poznań.</p><p>4.2.2.) Krótki opis przedmiotu zamówienia ${body}</p><p>4.2.6.) Główny kod CPV: 45231000-5</p>`;
    expect(extractBzpWorksite(title,scope(phrase))).toMatchObject({work_location:"Jabłkowo",location_review_status:"located",location_registry:expect.stringContaining("0594650"),location_accuracy_km:5});
    for(const bad of [phrase.replace("77/10 w","77/10 i 77/11 w"),phrase+" Kolejne roboty na działce nr 78/1.",phrase.replace(", gmina Skoki,",","),phrase.replace("gmina Skoki","gmina Wysoka")])expect(extractBzpWorksite(title,scope(bad)).location_review_status).not.toBe("located");
    expect(extractBzpWorksite(title,`<p>1.5.2.) ${phrase}</p>`).location_review_status).not.toBe("located");
    expect(extractBzpWorksite("Roboty drogowe w gminie Wysoka na odcinku od A do B",scope(phrase)).location_review_status).toBe("area");
  });
  it("never derives worksites or amendment deadlines from hidden or truncated HTML",async()=>{
    const source="<script>Miejsce realizacji zamówienia: Wągrowiec.</script><!-- Miejsce realizacji zamówienia: Gołańcz. --><template>Miejsce realizacji zamówienia: Oborniki.</template>";
    const update=bzpRow({noticeType:"NoticeUpdateNotice",noticeNumber:"2025/BZP 00512348/01",orderObject:"Zmiana ogłoszenia",submittingOffersDate:null,htmlBody:"<script>Numer zmienianego ogłoszenia w BZP: 2025/BZP 00512345/01 Termin składania ofert Przed zmianą: 2025-12-12 09:00 Po zmianie: 2025-12-19 12:00</script>"});
    const stub=vi.fn(async(input:URL)=>Response.json(input.searchParams.get("NoticeType")==="NoticeUpdateNotice"?[update]:input.searchParams.get("OrderType")==="Works"?[
      bzpRow({orderObject:"Budowa garażu",htmlBody:source}),
      bzpRow({noticeNumber:"2025/BZP 00512346/01",orderObject:"Budowa garażu",htmlBody:"<script>Miejsce realizacji zamówienia: Wągrowiec."}),
      bzpRow({noticeNumber:"2025/BZP 00512347/01",orderObject:"Budowa garażu",htmlBody:"Miejsce realizacji zamówienia: Wągrowiec."+"x".repeat(512*1024)}),
    ]:[]));
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(stub)});
    expect(result.notices).toHaveLength(4);
    for(const n of result.notices){expect(n.latitude).toBeUndefined();expect(n.work_location).toBeUndefined();}
    expect(result.notices.at(-1)).toMatchObject({is_update:true});
    expect(result.notices.at(-1)?.prior_external_id).toBeUndefined();expect(result.notices.at(-1)?.offer_deadline).toBeUndefined();
  });
  it("rejects impossible civil dates rather than silently shifting a deadline or publication",async()=>{
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(vi.fn(async(input:URL)=>Response.json(input.searchParams.get("OrderType")==="Works"?[
      bzpRow({submittingOffersDate:"2025-02-30T09:00:00+01:00"}),
      bzpRow({noticeNumber:"2025/BZP 00512346/01",publicationDate:"2025-02-30T09:00:00Z"}),
      bzpRow({noticeNumber:"2025/BZP 00512347/01",submittingOffersDate:"2025-12-04T24:00:00Z"}),
    ]:input.searchParams.get("NoticeType")==="NoticeUpdateNotice"?[bzpRow({noticeType:"NoticeUpdateNotice",noticeNumber:"2025/BZP 00512348/01",htmlBody:"Termin składania ofert Przed zmianą: 2025-12-12 09:00 Po zmianie: 2025-02-30 12:00",submittingOffersDate:"2025-12-19T10:00:00Z"})]:[])))});
    expect(result.notices).toHaveLength(3);expect(result.notices.every(n=>n.offer_deadline===undefined)).toBe(true);expect(result.sources[0].status).toBe("partial");
    const ted=await fetchTenderFeeds({now,sources:["ted"],fetchImpl:typed(vi.fn(async()=>Response.json({timedOut:false,totalNoticeCount:1,notices:[{"publication-number":"793015-2025","title-proc":{"pol":"Budowa"},"publication-date":"2025-02-30+01:00"}]})))});
    expect(ted.notices).toEqual([]);expect(ted.sources[0].status).toBe("partial");
  });
  it("quarantines contradictory exact-ID copies instead of letting the later response overwrite dates or worksite",async()=>{
    const other="2025/BZP 00512346/01";
    const rows=[bzpRow(),bzpRow({submittingOffersDate:"2025-12-13T08:00:00Z"}),bzpRow(),bzpRow({noticeNumber:other}),bzpRow({noticeNumber:other})];
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(vi.fn(async(input:URL)=>Response.json(input.searchParams.get("OrderType")==="Works"?rows:[])))});
    expect(result.notices.map(n=>n.external_id)).toEqual([other]);expect(result.sources[0]).toMatchObject({status:"partial",message:expect.stringContaining("sprzeczne kopie ogłoszeń (1)")});
  });
  it("reads official numbered BZP fields from original feed HTML only, never from amended body or ignored script",async()=>{
    const html="<p>4.1.8.) Możliwe jest składanie ofert częściowych: Nie</p><p>6.4.) Zamawiający wymaga wadium: Tak</p><p>6.4.1) Informacje dotyczące wadium: Zamawiający wymaga wniesienia wadium w wysokości: 12&nbsp;000,00 zł.</p><p>6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Nie</p><script>6.4.) Zamawiający wymaga wadium: Nie</script>";
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(vi.fn(async(input:URL)=>Response.json(input.searchParams.get("OrderType")==="Works"?[bzpRow({htmlBody:html}),bzpRow({noticeNumber:"2025/BZP 00512345/02",htmlBody:html})]:[])))});
    expect(result.notices.find(n=>n.external_id.endsWith("/01"))?.official_formal_evidence).toMatchObject({wadium:"yes",wadiumAmount:12000,security:"no"});
    expect(result.notices.find(n=>n.external_id.endsWith("/02"))?.official_formal_evidence).toBeUndefined();
  });
  it("captures exact no-wadium quote only from visible original BZP field",async()=>{
    const no="<p>6.4.) Zamawiający wymaga wadium: Nie</p><p>6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Nie</p>";
    const rows=[bzpRow({htmlBody:no}),bzpRow({noticeNumber:"2025/BZP 00512346/01",htmlBody:"<script>"+no+"</script>"}),bzpRow({noticeNumber:"2025/BZP 00512347/02",htmlBody:no})];
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(vi.fn(async(input:URL)=>Response.json(input.searchParams.get("OrderType")==="Works"?rows:[])))});
    expect(result.notices.find(n=>n.external_id==="2025/BZP 00512345/01")?.official_formal_evidence?.wadiumNoQuote).toBe("Zamawiający wymaga wadium: Nie");
    expect(result.notices.filter(n=>n.official_formal_evidence?.wadiumNoQuote)).toHaveLength(1);
  });
  it("discards conflicting formal snapshots for duplicate exact original notice identities",async()=>{
    const yes="<p>6.4.) Zamawiający wymaga wadium: Tak</p>",no="<p>6.4.) Zamawiający wymaga wadium: Nie</p>";
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(vi.fn(async(input:URL)=>Response.json(input.searchParams.get("OrderType")==="Works"?[bzpRow({htmlBody:yes}),bzpRow({htmlBody:no})]:[])))});
    expect(result.notices).toHaveLength(1);expect(result.notices[0].official_formal_evidence).toBeUndefined();
  });
  it("extracts exact linked original BZP plan fields, removes conflicting same-id refs, ignores amendment",async()=>{
    const fields="<h2>SEKCJA II – INFORMACJE PODSTAWOWE</h2><p>2.8.) Zamówienie albo umowa ramowa zostały ujęte w planie postępowań: Tak</p><p>2.9.) Numer planu postępowań w BZP: 2026/BZP 00021261/12/P</p><p>2.10.) Identyfikator pozycji planu postępowań: 1.1.7 Budowa ulicy</p><h2>SEKCJA III – UDOSTĘPNIANIE DOKUMENTÓW ZAMÓWIENIA</h2>";
    const rows=[bzpRow({noticeNumber:"2025/BZP 00512345/01",htmlBody:fields}),bzpRow({noticeNumber:"2025/BZP 00512346/01",htmlBody:fields}),bzpRow({noticeNumber:"2025/BZP 00512346/01",htmlBody:fields.replace("/12/P","/13/P")}),bzpRow({noticeNumber:"2025/BZP 00512345/02",htmlBody:fields}),bzpRow({noticeNumber:"2025/BZP 00512348/01",htmlBody:fields.replace("SEKCJA II – INFORMACJE PODSTAWOWE","SEKCJA IV – PRZEDMIOT ZAMÓWIENIA")})];
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(vi.fn(async(input:URL)=>Response.json(input.searchParams.get("OrderType")==="Works"?rows:[])))});
    expect(result.notices.find(n=>n.external_id==="2025/BZP 00512345/01")?.official_plan_reference).toMatchObject({ref:"2026/BZP 00021261/12/P",positions:["1.1.7"]});
    expect(result.notices.find(n=>n.external_id==="2025/BZP 00512346/01")?.official_plan_reference).toBeUndefined();
    expect(result.notices.find(n=>n.external_id.endsWith("/02"))?.official_plan_reference).toBeUndefined();
    expect(result.notices.find(n=>n.external_id==="2025/BZP 00512348/01")?.official_plan_reference).toBeUndefined();
  });
  it("prioritizes actual local scope over foreign unresolved titles and never uses buyer location as evidence",async()=>{
    const testRows=[
      bzpRow({noticeNumber:"2025/BZP 00512346/01",orderObject:"Modernizacja obiektów sportowych przy SP 6 w Pruszkowie",organizationProvince:"PL14"}),
      bzpRow({noticeNumber:"2025/BZP 00512347/01",orderObject:"Budowa garażu",organizationProvince:"PL30",objectId:"08df5b54-74fa-c0eb-2a2b-3b0001da767b",htmlBody:"1.4.2.) Miejscowość: Poznań. 4.2.2.) Krótki opis przedmiotu zamówienia: Budowa garażu w Gołańczy. 4.2.3.) Główny kod CPV: 45000000-7"}),
      bzpRow({noticeNumber:"2025/BZP 00512348/01",orderObject:"Budowa garażu",organizationCity:"Wągrowiec",organizationProvince:"PL30",htmlBody:"1.4.2.) Miejscowość: Wągrowiec."}),
      bzpRow({noticeNumber:"2025/BZP 00512349/01",orderObject:"Budowa hali w Obornikach",organizationProvince:"PL30"}),
    ];
    const result=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:typed(vi.fn(async(input:URL)=>Response.json(input.searchParams.get("OrderType")==="Works"?testRows:[])))});
    expect(result.notices[0]).toMatchObject({location_review_status:"ambiguous",locality_query:"Pruszkowie"});
    expect(result.notices[1]).toMatchObject({work_location:"Gołańcz",latitude:52.94306,source_url:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/08df5b54-74fa-c0eb-2a2b-3b0001da767b"});
    expect(result.notices[2].latitude).toBeUndefined();expect(result.notices[2].locality_query).toBeUndefined();
    expect(result.notices[3]).toMatchObject({work_location:"Oborniki",location_review_status:"located"});
    const center=[{center_lat:52.808,center_lon:17.199,radius_km:40}];expect(localityPriority(result.notices[3],center)).toBeGreaterThan(localityPriority(result.notices[0],center));
  });
  it("normalizes BZP notices, links changes, applies Warsaw deadline offset, never borrows buyer city", async () => {
    const fetchImpl = vi.fn(async (input: URL) => {
      expect(input.origin + input.pathname).toBe("https://ezamowienia.gov.pl/mo-board/api/v1/notice");
      expect(input.searchParams.get("PublicationDateFrom")).toBe("2025-12-02T07:00:00.000Z");
      const update = input.searchParams.get("NoticeType") === "NoticeUpdateNotice";
      return Response.json(update ? [bzpRow({
        noticeType: "NoticeUpdateNotice",
        noticeNumber: "2025/BZP 00512999/01",
        orderObject: "Zmiana warunku",
        cpvCode: "",
        submittingOffersDate: null,
        htmlBody: "<p>3.2.) Numer zmienianego ogłoszenia w BZP: 2025/BZP 00512345</p><p>3.3.) Identyfikator ostatniej wersji zmienianego ogłoszenia: 01</p><p>Termin składania ofert&nbsp; Przed zmianą: 2025-12-12 09:00 Po zmianie: 2025-12-15 12:00</p>",
      })] : [bzpRow(), bzpRow({
        noticeNumber: "2025/BZP 00512346/01",
        orderObject: "Przebudowa instalacji dla urzędu w Wągrowcu",
        organizationCity: "Wągrowiec",
        htmlBody: "<p>1.4.2.) Miejscowość: Wągrowiec</p>",
      }), bzpRow({
        noticeNumber: "2025/BZP 00512347/01",
        orderObject: "Modernizacja budynku w mieście Kaliszu",
      }), bzpRow({
        noticeNumber: "2025/BZP 00512348/01",
        orderObject: "Przebudowa instalacji w mieście Gnieźnie",
      })]);
    });
    const result = await fetchTenderFeeds({ now, sources: ["bzp"], fetchImpl: typed(fetchImpl) });
    expect(result.sources).toEqual([{ source: "bzp", status: "ok", count: 5 }]);
    expect(result.notices[0]).toMatchObject({
      reference, work_location: "Rogoźno", location_review_status:"located",
      cpv: ["45331210-1", "45310000-3"], offer_deadline: "2025-12-12T08:00:00.000Z",
      source_url: "https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2025%2FBZP%2000512345%2F01",
    });
    expect(result.notices[1].work_location).toBeUndefined();
    expect(result.notices[1].latitude).toBeUndefined();
    // Retain locality pins both in the former cut-off band and beyond it.
    expect(result.notices[2]).toMatchObject({ work_location: "Kalisz", location_review_status:"located", location_accuracy_km: 10 });
    expect(result.notices[3]).toMatchObject({ work_location: "Gniezno", location_review_status:"located" });
    expect(result.notices[4]).toMatchObject({
      reference, prior_external_id: "2025/BZP 00512345/01", is_update: true,
      revision_key: "2025/BZP 00512999/01", offer_deadline: "2025-12-15T11:00:00.000Z",
    });
  });
  it("backfills only the selected buyer province with a bounded 14-day BZP scope",async()=>{
    const fetchImpl=vi.fn(async(input:URL)=>{
      expect(input.searchParams.get("OrganizationProvince")).toBe("PL30");
      expect(input.searchParams.get("PublicationDateFrom")).toBe(new Date(now.getTime()-14*86400000).toISOString());
      expect(input.searchParams.get("PageSize")).toBe("100");
      if(input.searchParams.get("NoticeType")==="NoticeUpdateNotice")expect(input.searchParams.has("OrderType")).toBe(false);
      return Response.json(input.searchParams.get("OrderType")==="Works"?[bzpRow({orderObject:"Modernizacja dla urzędu",organizationProvince:"PL30",organizationCity:"Wągrowiec",htmlBody:"<p>Miejscowość: Wągrowiec</p>"})]:[]);
    });
    const result=await fetchTenderFeeds({now,regionalProvince:"PL30",sources:["ted"],fetchImpl:typed(fetchImpl)});
    expect(fetchImpl).toHaveBeenCalledTimes(3);expect(result.sources).toEqual([{source:"bzp",status:"ok",count:1}]);
    expect(result.notices[0]).toMatchObject({region_hint:"PL30"});expect(result.notices[0].latitude).toBeUndefined();
  });
  it("preserves normalized notices for workspace-specific custom keyword selection", async () => {
    const fetchImpl = vi.fn(async (input: URL) => Response.json(input.searchParams.get("OrderType") === "Services"
      ? [bzpRow({ orderObject: "Ochrona zabytków", cpvCode: "92522000-6", orderType: "Services" })] : []));
    const result = await fetchTenderFeeds({ now, sources: ["bzp"], fetchImpl: typed(fetchImpl) });
    expect(result.notices).toHaveLength(1);
    expect(result.notices[0].title).toBe("Ochrona zabytków");
  });
  it("uses SearchAfter last ObjectId, handles duplicates and preserves partial results", async () => {
    const page = Array.from({ length: 100 }, (_, i) => bzpRow({
      noticeNumber: `2025/BZP ${String(51_000 + i).padStart(8, "0")}/01`,
      objectId: `cursor-${i}`,
    }));
    const fetchImpl = vi.fn(async (input: URL, init: RequestInit) => {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      if (input.searchParams.get("NoticeType") === "NoticeUpdateNotice") return Response.json({ error: "test" }, { status: 429 });
      return Response.json(input.searchParams.has("SearchAfter") ? [page[0]] : page);
    });
    const result = await fetchTenderFeeds({ now, sources: ["bzp"], fetchImpl: typed(fetchImpl) });
    expect(fetchImpl.mock.calls[1][0].searchParams.get("SearchAfter")).toBe("cursor-99");
    expect(result.notices).toHaveLength(100);
    expect(result.sources[0]).toMatchObject({ status: "partial", message: expect.stringContaining("HTTP 429") });
  });
  it("joins localized TED performance and revision fields; never invents deadlines among lots", async () => {
    const fetchImpl = vi.fn(async (input: string, init: RequestInit) => {
      expect(input).toBe("https://api.ted.europa.eu/v3/notices/search");
      expect(init.method).toBe("POST");
      expect(init.redirect).toBe("error");
      const payload = JSON.parse(String(init.body));
      expect(payload.query).toContain("place-of-performance IN (POL)");
      expect(payload.page).toBe(1);
      return Response.json({ timedOut: false, totalNoticeCount: 1, notices: [{
        "title-proc": { pol: "Roboty instalacyjne" },
        "buyer-name": { pol: ["Zamawiający"] },
        "publication-number": "793015-2025",
        "publication-date": "2025-12-03+01:00",
        "place-of-performance-city-proc": ["Chodzież"],
        "place-of-performance-city-lot": ["Margonin"],
        "deadline-receipt-tender-date-lot": ["2025-12-22+01:00", "2025-12-23+01:00"],
        "deadline-receipt-tender-time-lot": ["12:00:00+01:00", "09:00:00+01:00"],
        "change-notice-version-identifier": "721360-2025",
        "procedure-identifier": "12345678-2222-3333-4444-123456789abc",
        "main-classification-proc": ["45310000"],
      }] });
    });
    const result = await fetchTenderFeeds({ now, sources: ["ted"], fetchImpl: typed(fetchImpl) });
    expect(result.sources[0]).toMatchObject({ status: "ok" });
    expect(result.notices[0]).toMatchObject({
      work_location: "Chodzież, Margonin", is_update: true, prior_external_id: "721360-2025",
      published_at: "2025-12-02T23:00:00.000Z",
    });
    expect(result.notices[0].latitude).toBeUndefined();
    expect(result.notices[0].offer_deadline).toBeUndefined();
  });
  it("distinguishes official empty results from HTTP failures, repeated pages, and unsupported sources", async () => {
    const mixed = await fetchTenderFeeds({ now, sources: ["TED", "bzp", "other"], fetchImpl: (async (input) =>
      String(input).includes("api.ted") ? Response.json({}, { status: 503 }) : Response.json([])) as typeof fetch });
    expect(mixed.sources).toEqual([
      { source: "ted", status: "error", message: "HTTP 503", count: 0 },
      { source: "bzp", status: "ok", count: 0 },
      { source: "other", status: "error", message: "brak obsługi tego źródła", count: 0 },
    ]);
    const result = await fetchTenderFeeds({ now, sources: ["bzp"], fetchImpl: (async () =>
      Response.json(Array.from({ length: 100 }, () => bzpRow()))) as typeof fetch });
    expect(result.sources[0]).toMatchObject({ status: "partial", message: expect.stringContaining("brak kolejnego kursora") });
  });
  it("retries the same read-only cursor only on transient failures and not on rate limits", async () => {
    const fetchImpl = vi.fn(async (input: URL) => {
      if (fetchImpl.mock.calls.length === 1) return Response.json({}, { status: 503 });
      if (input.searchParams.get("OrderType") === "Services") return Response.json({}, { status: 429 });
      return Response.json([]);
    });
    const result = await fetchTenderFeeds({ now, sources: ["bzp"], fetchImpl: typed(fetchImpl) });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(String(fetchImpl.mock.calls[0][0])).toBe(String(fetchImpl.mock.calls[1][0]));
    expect(result.sources[0]).toMatchObject({ status: "partial", message: expect.stringContaining("HTTP 429") });
  });
  it("rejects a short TED final page with an inconsistent official total", async () => {
    const result = await fetchTenderFeeds({ now, sources: ["ted"], fetchImpl: async () => Response.json({
      notices: [], timedOut: false, totalNoticeCount: 1,
    }) });
    expect(result.sources[0]).toMatchObject({ status: "partial", message: expect.stringContaining("niespójna") });
  });
  it("preserves explicitly unknown work sites, even when a local city appears in the title", async () => {
    const fetchImpl = vi.fn(async (input: URL) => Response.json(input.searchParams.get("NoticeType") === "ContractNotice"
      ? [bzpRow({ orderObject: "Przebudowa instalacji w Wągrowcu", htmlBody: "<p>Miejsce realizacji zamówienia: Inna miejscowość.</p>" })]
      : []));
    const result = await fetchTenderFeeds({ now, sources: ["bzp"], fetchImpl: typed(fetchImpl) });
    expect(result.notices[0]).toMatchObject({ work_location: "Inna miejscowość" });
    expect(result.notices[0].latitude).toBeUndefined();
  });
});

describe("worksite with administrative context",()=>{
 const body=(...scopes:string[])=>scopes.map(s=>'<p>4.2.2.) Krótki opis przedmiotu zamówienia '+s+'</p><p>4.2.6.) Główny kod CPV: 45000000-7</p>').join('');
 const poznan={name:"Zarząd Zieleni Miejskiej",city:"Poznań",province:"PL30"};
 it("uses a named city independently present in the work scope and matching authority; never the authority alone",()=>{
  const title="Modernizacja boiska przy ul. Horacego w Poznaniu",scope="Przedmiot zamówienia obejmuje modernizację boiska przy ul. Horacego w Poznaniu.";
  expect(extractBzpWorksite(title,body(scope),undefined,poznan)).toMatchObject({work_location:"Poznań",location_review_status:"located",location_accuracy_km:10});
  expect(extractBzpWorksite("Roboty budowlane",body("Wykonanie prac remontowych."),undefined,poznan).latitude).toBeUndefined();
  expect(extractBzpWorksite(title,body(scope),undefined,{...poznan,province:"PL04"}).latitude).toBeUndefined();
 });
 it("distinguishes a named branch from the unrelated organization headquarters",()=>{
  const title="Remont budynku Oddział w Poznaniu",scope="Wykonanie remontu budynku Oddział w Poznaniu.";
  expect(extractBzpWorksite(title,body(scope),undefined,{name:"Instytut – Oddział w Poznaniu",city:"Gliwice",province:"PL24"})).toMatchObject({work_location:"Poznań",location_review_status:"located"});
 });
 it("resolves the named municipal road only within a corroborated named commune",()=>{
  const title="Remont drogi gminnej w miejscowości Mirosław",scope="Remont drogi gminnej w miejscowości Mirosław.";
  expect(extractBzpWorksite(title,body(scope),undefined,{name:"Gmina Słupno",city:"Słupno",province:"PL14"})).toMatchObject({work_location:"Mirosław",location_review_status:"located",location_registry:expect.stringContaining("0575781")});
  expect(extractBzpWorksite(title,body(scope+" Miejsce: gmina Inna."),undefined,{name:"Gmina Słupno",city:"Słupno",province:"PL14"}).latitude).toBeUndefined();
 });
 it("distinguishes several municipal areas from a single pinpoint and does not pin the first incomplete lot",()=>{
  const area=extractBzpWorksite("Prace konserwatorskie terenów zieleni w Poznaniu",body("Konserwacja terenów zieleni w Poznaniu.","Konserwacja terenów zieleni w Poznaniu."),undefined,poznan);
  expect(area.location_review_status).toBe("area");expect(area.latitude).toBeUndefined();
  const multi=extractBzpWorksite("Roboty budowlane",body("Roboty budowlane w Wągrowcu.","Roboty budowlane według odrębnego wykazu."),undefined,poznan);
  expect(multi.location_review_status).toBe("multi_site");expect(multi.latitude).toBeUndefined();
 });
});
