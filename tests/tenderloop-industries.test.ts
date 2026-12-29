import { describe, expect, it, vi } from "vitest";
import { classifyTenderIndustries, defaultIndustries, isIndustry, matchesTenderIndustry, tenderKeywordMatches } from "../lib/tenders/industries";
import { defaults } from "../lib/tenders/policy";
import { fetchTenderFeeds } from "../lib/tenders/scanner";
import { isTenderRelevant, runTenderScan, tenderScanDistance } from "../lib/tenders/run-scan";

vi.mock("server-only", () => ({}));
const createDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/service", () => ({ createServiceSupabaseClient: createDb }));

describe("TenderLoop editable sector filters", () => {
  it("uses the established defaults and accepts only known IDs", () => {
    expect(defaultIndustries).toEqual(["construction", "sanitary", "electrical", "small_road", "hvac", "telecom"]);
    expect(isIndustry("hvac")).toBe(true);
    expect(isIndustry("__proto__")).toBe(false);
  });

  it.each([
    ["Przebudowa ulicy Janta – Połczyńskiego z wodociągiem i kanalizacją", ["45233120-6"], ["sanitary", "general_road"], true],
    ["Wymiana rozdzielnicy głównej w Zespole Szkół", ["45310000-3"], ["electrical"], true],
    ["Budowa garażu z zapleczem gospodarczym", ["45210000-2"], ["construction"], true],
    ["Kanał grawitacyjny i wodociąg osiedla", ["45231300-8"], ["sanitary"], true],
    ["Roboty odcinkowe NN", ["45232200-4"], ["electrical"], true],
    ["Serwis klimatyzacji i wentylacji", ["50730000-1"], ["hvac"], true],
    ["Opracowanie dokumentacji projektowej kanalizacji", ["71320000-7"], ["design"], false],
    ["Zaprojektuj i wybuduj oświetlenie uliczne", ["71320000-7", "45316110-9"], ["electrical", "design"], true],
    ["Dostawa i montaż klimatyzatorów", ["45331200-8"], ["hvac"], true],
    ["Dostawa energii elektrycznej", ["09310000-5"], [], false],
    ["Dostawa rur do sieci wodociągowej", ["44163000-0"], [], false],
    ["Naprawy cząstkowe chodnika przy wjeździe", ["45233142-6"], ["small_road"], true],
    ["Całoroczne naprawy cząstkowe jezdni i chodników na terenie miasta Gniezna", ["45233142-6"], ["general_road"], false],
    ["Budowa autostrady – wykopy", ["45233110-3"], ["general_road"], false],
    ["Budowa światłowodu między budynkami", ["45232300-5"], ["small_road", "telecom"], true],
    ["Ekspertyza konstrukcji wiaduktu", ["71320000-7"], ["design"], false],
    ["Przebudowa ul. Szkolnej", [], ["general_road"], false],
    ["Wykonanie naprawy okresowej na 4-tym poziomie utrzymania 30 lokomotyw elektrycznych serii EU160", ["50222000"], [], false],
    ["Wykonanie naprawy okresowej na 4-tym poziomie utrzymania 30 lokomotyw elektrycznych serii EU160", [], [], false],
    ["Naprawa instalacji elektrycznej w lokomotywowni", ["45310000-3"], ["electrical"], true],
    ["Modernizacja infrastruktury elektroenergetycznej na linii kolejowej", ["45232200-4"], ["electrical"], true],
    ["Remont instalacji elektrycznej w hali napraw lokomotyw", ["45310000-3"], ["electrical"], true],
    ["Naprawa oświetlenia peronu przy stanowisku wagonów", [], ["electrical"], true],
    ["Naprawa okresowa wagonów elektrycznych", [], [], false],
    ["Sprawowanie wielobranżowego nadzoru inwestorskiego oraz pełnienie funkcji inwestora zastępczego nad realizacją zadania pn. Budowa przedszkola miejskiego w Zamościu na Osiedlu Karolówka", ["71520000-9", "71540000-5", "71247000-1", "71521000-6"], ["design"], false],
    ["Sprawowanie wielobranżowego nadzoru inwestorskiego oraz pełnienie funkcji inwestora zastępczego nad realizacją zadania pn. Budowa przedszkola miejskiego w Zamościu na Osiedlu Karolówka", [], ["design"], false],
    ["Wywóz oraz zagospodarowanie ustabilizowanych komunalnych osadów ściekowych o kodzie 19 08 05 z oczyszczalni ścieków w miejscowości Lipnica Wielka w roku 2027", ["90513600-2", "90513700-3", "90513900-5"], [], false],
    ["Wywóz oraz zagospodarowanie ustabilizowanych komunalnych osadów ściekowych o kodzie 19 08 05 z oczyszczalni ścieków w miejscowości Lipnica Wielka w roku 2027", [], [], false],
    ["Modernizacja ewidencji gruntów i budynków – 2 Części", ["71354300", "71355000"], ["design"], false],
    ["Modernizacja ewidencji gruntów i budynków – 2 Części", [], [], false],
    ["Modernizacja budynku wydziału ewidencji gruntów i budynków", ["45210000-2"], ["construction"], true],
    ["Modernizacja oczyszczalni ścieków i wywóz osadów", ["45232421-9"], ["sanitary"], true],
    ["Budowa przedszkola z nadzorem autorskim", ["45210000-2", "71520000-9"], ["construction", "design"], true],
    ["Usługa Ochrony budynku – przy ul. Motylewskiej 7 w Pile i monitoring systemu alarmowego wraz z konserwacją - monitorowanie budynków pompowni na terenie Nadzoru Wodnego w Strzelcach Krajeńskich.", ["79710000-4", "79711000-1"], [], false],
    ["Usługa Ochrony budynku – przy ul. Motylewskiej 7 w Pile i monitoring systemu alarmowego wraz z konserwacją - monitorowanie budynków pompowni na terenie Nadzoru Wodnego w Strzelcach Krajeńskich.", [], [], false],
    ["Usługa ochrony budynku pompowni oraz montaż nowej instalacji elektrycznej", ["79710000-4","45310000-3"], ["sanitary","electrical"], true],
    ["Usługa ochrony budynku i monitoring systemu alarmowego oraz konserwacja pompowni", [], ["sanitary"], true],
    ["Usługa ochrony budynku i monitoring systemu alarmowego oraz naprawa instalacji elektrycznej", ["79710000-4"], ["electrical"], true],
    ["Naprawa i konserwacja pompowni oraz urządzeń wodociągowych", ["50511100-1"], ["sanitary"], true],
    ["Transport sanitarny szpiku", ["85143000-3"], [], false],
    ["Transport sanitarny pacjentów", [], [], false],
    ["Wykonanie usług transportu sanitarnego", ["85143000-3"], [], false],
    ["Remont instalacji sanitarnej w szpitalu", ["45330000-9"], ["sanitary"], true],
  ] as const)("classifies %s", (title, cpv, expected, defaultMatch) => {
    expect(classifyTenderIndustries({ title, cpv })).toEqual(expected);
    expect(matchesTenderIndustry({ title, cpv })).toBe(defaultMatch);
  });

  it("does not re-admit official rolling-stock repair through a broad electrical keyword", () => {
    const title = "Wykonanie naprawy okresowej na 4-tym poziomie utrzymania 30 lokomotyw elektrycznych serii EU160";
    expect(isTenderRelevant({title,cpv:["50222000"]}, ["naprawy okresowej", "lokomotyw elektrycznych"], ["electrical"])).toBe(false);
    expect(tenderKeywordMatches(title,["lokomotyw elektrycznych"])).toBe(false);
  });

  it("adds opt-in sectors without automatically keeping defaults", () => {
    expect(isTenderRelevant({ title: "Serwis klimatyzacji" }, [], ["hvac"])).toBe(true);
    expect(isTenderRelevant({ title: "Budowa garażu" }, [], ["hvac"])).toBe(false);
    expect(isTenderRelevant({ title: "Budowa garażu" }, [], [])).toBe(false);
  });

  it("matches custom phrases intentionally and keeps routine utility procurement excluded", () => {
    expect(tenderKeywordMatches("Opracowanie MAPY DO CELÓW projektowych", ["mapy do celow"])).toBe(true);
    expect(tenderKeywordMatches("Audyt pozyskania ekologicznego opału", ["eko", "  ", ".*"])).toBe(false);
    expect(tenderKeywordMatches("Dostawa energii elektrycznej", ["energii elektrycznej"])).toBe(false);
    expect(matchesTenderIndustry({ title: "Pielęgnacja zieleni osiedlowej" }, [], ["pielęgnacja zieleni"])).toBe(true);
  });

  it("classifies representative points around the configured radius conservatively", () => {
    expect(tenderScanDistance(null, 40, null)).toBe("unknown");
    expect(tenderScanDistance(38, 40, 2)).toBe("borderline");
    expect(tenderScanDistance(42, 40, 2)).toBe("borderline");
    expect(tenderScanDistance(42.01, 40, 2)).toBe("outside");
    expect(tenderScanDistance(37.99, 40, 2)).toBe("inside");
    expect(tenderScanDistance(60, 75, 2)).toBe("inside");
    expect(tenderScanDistance(40, 40, null)).toBe("inside");
  });
});

describe("TenderLoop scan entrypoint", () => {
  function query(data: unknown = null) {
    const response = { data, error: null };
    const q = {
      insert: vi.fn(), update: vi.fn(), select: vi.fn(), eq: vi.fn(), in: vi.fn(), is:vi.fn(), contains:vi.fn(), gte:vi.fn(), order: vi.fn(), limit: vi.fn(),
      single: vi.fn().mockResolvedValue(response), maybeSingle: vi.fn().mockResolvedValue(response),
      returns: vi.fn().mockResolvedValue(response), then: vi.fn().mockImplementation(resolve => resolve(response)),
    };
    for (const step of [q.insert, q.update, q.select, q.eq, q.in, q.is, q.contains, q.gte, q.order, q.limit]) step.mockReturnValue(q);
    return q;
  }

  it("does not write a case or amendment when the exact BZP ID has contradictory snapshots",async()=>{
    const now=new Date("2026-12-22T09:00:00Z"),row={noticeType:"ContractNotice",noticeNumber:"2026/BZP 00512345/01",orderObject:"Budowa garażu w Gołańczy",organizationName:"Gmina Test",publicationDate:"2026-12-22T08:00:00Z",submittingOffersDate:"2027-01-05T08:00:00Z",cpvCode:"45210000-2"};
    const feeds=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(url:URL)=>Response.json(url.searchParams.get("OrderType")==="Works"?[row,{...row,submittingOffersDate:"2027-01-06T08:00:00Z"}]:[])) as unknown as typeof fetch});
    expect(feeds.notices).toEqual([]);expect(feeds.sources[0].status).toBe("partial");
    const claim=query({id:"run"}),done=query();const calls=[claim,done];
    const from=vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected case mutation");return q;});createDb.mockReturnValue({from});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:defaults,feeds});
    expect(result).toMatchObject({status:"partial",summary:{created:0,updated:0,sources:[{source:"bzp",status:"partial",count:0}]}});
    expect(from.mock.calls).toEqual([["tender_scan_runs"],["tender_scan_runs"]]);expect(done.update).toHaveBeenCalledWith(expect.objectContaining({status:"partial"}));expect(calls).toHaveLength(0);
  });
  it("scans the same official Poznań design notice outside 30km and inside 60km only with design selected", async()=>{
    const now=new Date("2026-12-22T09:00:00Z");
    const feeds=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(url:URL)=>Response.json(url.searchParams.get("OrderType")==="Services"?[{
      noticeType:"ContractNotice",noticeNumber:"2026/BZP 00512345/01",orderObject:"Ekspertyza konstrukcji wiaduktu",
      htmlBody:"Miejsce realizacji zamówienia: miasto Poznań.",publicationDate:"2026-12-22T08:00:00Z",
      cpvCode:"71320000-7",organizationName:"Zamawiający",organizationCity:"Wągrowiec"
    }]:[])) as unknown as typeof fetch});
    expect(feeds.notices).toHaveLength(1);
    const run=async(radius:number,industries:typeof defaults.industries,expectedInsert:boolean)=>{
      const insert=query({id:"case"});
      const calls=[query({id:"run"}),query([]),...(expectedInsert?[query([]),insert,query()]:[]),query()];
      createDb.mockReturnValue({from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
      const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:{...defaults,industries,radius_km:radius},feeds});
      expect(calls).toHaveLength(0);
      if(expectedInsert)expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({work_location:"Poznań"}));
      return result.summary;
    };
    expect(await run(30,["design"],false)).toMatchObject({created:0,outside:1});
    expect(await run(60,defaults.industries,false)).toMatchObject({created:0,filtered:1});
    expect(await run(60,["design"],true)).toMatchObject({created:1,outside:0});
  });

  it("admits a corroborated named municipal area for review in a regular local scan",async()=>{
    const now=new Date("2026-12-28T19:00:00Z"),title="Rozwój infrastruktury kultury w gminie Czerniejewo poprzez remont części wielofunkcyjnego budynku użyteczności publicznej";
    const feeds=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(url:URL)=>Response.json(url.searchParams.get("OrderType")==="Works"?[{
      noticeType:"ContractNotice",noticeNumber:"2026/BZP 00617770/01",orderObject:title,
      htmlBody:`<h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>${title}. Zakres obejmuje remont budynku.</p><h3>4.2.6.) Główny kod CPV: 45210000-2</h3>`,publicationDate:"2026-12-28T10:00:00Z",submittingOffersDate:"2027-01-20T08:00:00Z",cpvCode:"45210000-2",organizationName:"GMINA CZERNIEJEWO",organizationCity:"Czerniejewo",organizationProvince:"PL30"
    }]:[])) as unknown as typeof fetch});
    const notice=feeds.notices[0];expect(notice).toMatchObject({work_location:"gmina Czerniejewo, woj. wielkopolskie",location_review_status:"area"});
    const insert=query({id:"area-case"}),event=query(),calls=[query({id:"run"}),query([]),query([]),insert,event,query()];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:{...defaults,radius_km:60},feeds});
    expect(result.summary).toMatchObject({created:1,unknown:1,confirmedInside:0});
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({work_location:notice.work_location,latitude:null,longitude:null,distance_km:null,location_review_status:"area",status:"new"}));
    expect(event.insert).toHaveBeenCalledWith(expect.objectContaining({detail:expect.objectContaining({location_state:"unknown",location_verified:false})}));
    expect(calls).toHaveLength(0);
  });

  it("admits official Poznań hospital HVAC city area without inventing a point",async()=>{
    const now=new Date("2026-12-22T19:00:00Z"),title="Wykonanie przeglądów i napraw wraz z częściami zamiennymi klimatyzatorów w obiektach Szpitala Wojewódzkiego w Poznaniu";
    const record={noticeType:"ContractNotice",noticeNumber:"2026/BZP 00613801/01",orderObject:title,
      htmlBody:`<h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>${title}</p><h3>4.2.6.) Główny kod CPV: 50730000-1</h3>`,publicationDate:"2026-12-22T13:05:50.038Z",submittingOffersDate:"2027-01-15T08:00:00Z",cpvCode:"50730000-1",organizationName:"Szpital Wojewódzki w Poznaniu",organizationCity:"Poznań",organizationProvince:"PL30"};
    const feeds=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(url:URL)=>Response.json(url.searchParams.get("OrderType")==="Services"?[record]:[])) as unknown as typeof fetch});
    const notice=feeds.notices[0];expect(notice).toMatchObject({work_location:"Poznań – obszar robót",location_review_status:"area"});expect(notice.latitude).toBeUndefined();
    const insert=query({id:"area-case"}),event=query(),calls=[query({id:"run"}),query([]),query([]),insert,event,query()];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:{...defaults,radius_km:60},feeds});
    expect(result.summary).toMatchObject({created:1,unknown:1,confirmedInside:0});
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({work_location:notice.work_location,latitude:null,longitude:null,distance_km:null,location_review_status:"area"}));expect(calls).toHaveLength(0);
  });

  it("enriches an existing ambiguous new Poznań case with official area, preserving stage and pointlessness",async()=>{
    const now=new Date("2026-12-22T19:00:00Z"),title="Wykonanie przeglądów i napraw wraz z częściami zamiennymi klimatyzatorów w obiektach Szpitala Wojewódzkiego w Poznaniu";
    const record={noticeType:"ContractNotice",noticeNumber:"2026/BZP 00613801/01",orderObject:title,
      htmlBody:`<h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>${title}</p><h3>4.2.6.) Główny kod CPV: 50730000-1</h3>`,publicationDate:"2026-12-22T13:05:50.038Z",submittingOffersDate:"2027-01-15T08:00:00Z",cpvCode:"50730000-1",organizationName:"Szpital Wojewódzki w Poznaniu",organizationCity:"Poznań",organizationProvince:"PL30"};
    const feeds=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(url:URL)=>Response.json(url.searchParams.get("OrderType")==="Services"?[record]:[])) as unknown as typeof fetch});
    const old={id:"old",external_id:record.noticeNumber,status:"new",updated_at:now.toISOString(),latitude:null,longitude:null,location_accuracy_km:null,work_location:"Poznań",location_review_status:"ambiguous",location_review_source:"tytuł ogłoszenia",worksite_set:null};
    const change=query({id:"old"}),audit=query(),calls=[query({id:"run"}),query([old]),change,audit,query()];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:{...defaults,radius_km:60},feeds});
    expect(result.summary).toMatchObject({created:0,geolocationUpdated:1,duplicate:1});
    expect(change.update).toHaveBeenCalledWith(expect.objectContaining({work_location:"Poznań – obszar robót",latitude:null,longitude:null,distance_km:null,location_review_status:"area"}));expect(change.update).not.toHaveBeenCalledWith(expect.objectContaining({status:expect.anything()}));
    expect(change.eq).toHaveBeenCalledWith("updated_at",now.toISOString());expect(change.eq).toHaveBeenCalledWith("status","new");expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({kind:"location_enriched"}));expect(calls).toHaveLength(0);
    for(const retained of [{...old,status:"observed"},{...old,status:"formal"},{...old,location_review_source:"ręczna edycja użytkownika"},{...old,location_review_status:"area"},{...old,source_revision_published_at:"2026-12-22T14:00:00Z"},{...old,latitude:52.4,longitude:16.9,location_accuracy_km:10,location_review_status:"located"}]){
      const remaining=[query({id:"run"}),query([retained]),query()];createDb.mockReturnValue({from:vi.fn(()=>{const q=remaining.shift();if(!q)throw new Error("unexpected case mutation");return q;})});
      const unchanged=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:{...defaults,radius_km:60},feeds});
      expect(unchanged.summary).toMatchObject({created:0,geolocationUpdated:0,duplicate:1,failed:0});expect(remaining).toHaveLength(0);
    }
  });

  it("keeps a single multi-site tender and excludes only a complete all-outside set",async()=>{
    const now=new Date("2026-12-22T09:00:00Z");
    const feeds=await fetchTenderFeeds({now,sources:["ted"],fetchImpl:(async()=>Response.json({totalNoticeCount:1,timedOut:false,notices:[{
      "publication-number":"793015-2025","publication-date":"2026-12-22+01:00","title-proc":{pol:"Roboty budowlane"},
      "buyer-name":{pol:["Zamawiający"]},"main-classification-proc":["45000000"],
      "place-of-performance-city-proc":["miasto Gołańcz","miasto Kalisz"]
    }]})) as typeof fetch});
    const notice=feeds.notices[0];expect(notice.worksite_set?.completeness).toBe("complete");
    const current=query({id:"case"}),calls=[query({id:"run"}),query([]),query([]),current,query(),query()];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:defaults,feeds});
    expect(result.summary).toMatchObject({created:1,multiComplete:1,multiMixed:1,confirmedInside:0});
    expect(current.insert).toHaveBeenCalledWith(expect.objectContaining({latitude:null,longitude:null,location_review_status:"multi_site",worksite_set:notice.worksite_set}));
    const outsideCalls=[query({id:"run"}),query([]),query()];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=outsideCalls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const outside=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:{...defaults,center_lat:54.1,center_lon:19.2},feeds});
    expect(outside.summary).toMatchObject({created:0,outside:1});expect(outsideCalls).toHaveLength(0);
    const old={id:"old",external_id:notice.external_id,status:"new",updated_at:now.toISOString(),latitude:52.9,longitude:17.2,location_accuracy_km:10,location_review_source:"tytuł ogłoszenia + GUGiK PRNG",worksite_set:null};
    const update=query({id:"old"}),upgradeCalls=[query({id:"run"}),query([old]),update,query(),query()];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=upgradeCalls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const upgraded=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:defaults,feeds});
    expect(upgraded.summary).toMatchObject({multiEnriched:1,created:0});expect(upgradeCalls).toHaveLength(0);
    expect(update.eq).toHaveBeenCalledWith("updated_at",now.toISOString());expect(update.eq).toHaveBeenCalledWith("latitude",old.latitude);
    expect(update.update).toHaveBeenCalledWith(expect.objectContaining({latitude:null,longitude:null,worksite_set:notice.worksite_set}));
    const manualCalls=[query({id:"run"}),query([{...old,location_review_source:"ręczna weryfikacja użytkownika"}]),query()];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=manualCalls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const manual=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",now,mode:"manual",settings:defaults,feeds});
    expect(manual.summary).toMatchObject({multiEnriched:0,created:0});expect(manualCalls).toHaveLength(0);

  });

  it("preserves borderline coordinates and processes amendments before today’s sector and radius filters", async () => {
    const settings = { ...defaults, center_lat: 53, center_lon: 17, radius_km: 40, industries: ["electrical"] as const };
    const tracked = {
      id: "tracked-case", source: "bzp", external_id: "P", revision_key: "V1", status: "formal",
      reference: null, offer_deadline: "2026-12-29T10:00:00Z", published_at: "2026-12-21T10:00:00Z",
    };
    const current = query({ id: "borderline-case" });
    const addEvent = query();
    const rpc=vi.fn().mockResolvedValue({data:{state:"applied",old_deadline:tracked.offer_deadline,new_deadline:"2027-01-03T08:00:00Z"},error:null});
    const apply: Array<ReturnType<typeof query>> = [
      query({ id: "run" }), query([tracked]), query([]), current, addEvent, query(),
    ];
    const from = vi.fn().mockImplementation(() => {
      const expected = apply.shift();
      if (!expected) throw new Error("Unexpected DB call");
      return expected;
    });
    createDb.mockReturnValue({ from,rpc });
    const info = await runTenderScan({reprocessExisting:false,
      workspaceId: "workspace", now: new Date("2026-12-22T09:00:00Z"), mode: "manual",
      settings: { ...settings, industries: [...settings.industries] },
      feeds: {
        sources: [{ source: "bzp", status: "ok", count: 4 }],
        notices: [
          { source: "bzp", reference: "", buyer: "Gmina Test", external_id: "2026/BZP 00512345/01", title: "Montaż rozdzielnicy elektrycznej", cpv:["45310000-3","45310000"],
            source_url: "https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2026%2FBZP%2000512345%2F01", official_plan_reference:{ref:"2026/BZP 00021261/12/P",positions:["1.1.7"],positionsIncomplete:false},official_formal_evidence:{wadium:"yes",lots:"no",wadiumAmount:10000,wadiumQuote:{field:"6.4.1",text:"wadium w wysokości 10 000 zł",fragment:true},participation:"yes",security:"unknown",qualifications:[],visit:null}, latitude: 53.365, longitude: 17, location_accuracy_km: 2 },
          { source: "bzp", reference: "", buyer: "", external_id: "NEW-F", title: "Montaż rozdzielnicy elektrycznej",
            source_url: "https://example.test/2", latitude: 53.400, longitude: 17, location_accuracy_km: 2 },
          { source: "bzp", reference: "", buyer: "", external_id: "NEW-B", title: "Budowa garażu",
            source_url: "https://example.test/3", latitude: 53.01, longitude: 17, location_accuracy_km: 2 },
          { source: "bzp", reference: "", buyer: "", external_id: "MOD", prior_external_id: "P", title: "Zmiana warunków postępowania",
            source_url: "https://example.test/4", is_update: true, revision_key: "V2", latitude: 55, longitude: 17,
            published_at: "2026-12-22T08:30:00Z", previous_offer_deadline:tracked.offer_deadline, offer_deadline: "2027-01-03T08:00:00Z" },
        ],
      },
    });
    expect(info).toMatchObject({ status: "ok", summary: { created: 1, outside: 1, filtered: 1, updated: 1, borderline: 1,noticePlanHints:{total:1,items:[{ref:"2026/BZP 00021261/12/P",location:"borderline"}]},highlights:{total:2,items:[{id:tracked.id,kind:"change",deadline:"2027-01-03T08:00:00.000Z"},{kind:"new",location:"borderline",industries:["Elektryczna"],formal:{wadiumAmount:10000},plan:{ref:"2026/BZP 00021261/12/P"}}]}} });
    expect(current.insert).toHaveBeenCalledWith(expect.objectContaining({
      external_id: "2026/BZP 00512345/01", original_cpv_codes:["45310000"], latitude: 53.365, longitude: 17, location_accuracy_km: 2, distance_km: null,
    }));
    expect(addEvent.insert).toHaveBeenCalledWith(expect.objectContaining({
      kind: "source_added", detail: expect.objectContaining({ location_state: "borderline", location_verified: false,original_formal_evidence:expect.objectContaining({wadiumAmount:10000}) }),
    }));
    expect(rpc).toHaveBeenCalledWith("apply_tender_source_revision",expect.objectContaining({p_revision:"V2",p_tender_id:tracked.id,p_expected_revision:"V1"}));
    expect(apply).toHaveLength(0);
  });
  it("regional backfill keeps only verified future deadlines and applies linked extension",async()=>{
    const original={id:"case",source:"bzp",external_id:"P",reference:"R",revision_key:null,status:"new",offer_deadline:"2026-12-21T09:00:00Z",published_at:"2026-12-10T09:00:00Z"};
    const claim=vi.fn().mockResolvedValueOnce({data:{state:"claimed",id:"run",run_key:"regional:PL30:d15-22:2026-12-22"},error:null}).mockResolvedValueOnce({data:{state:"applied",old_deadline:"2027-01-03T10:00:00Z",new_deadline:"2027-01-03T10:00:00Z"},error:null}),insert=query({...original,offer_deadline:"2027-01-03T10:00:00.000Z"}),done=query();
    const calls=[query([]),query([]),query([]),insert,query(),done];
    createDb.mockReturnValue({rpc:claim,from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const n={source:"bzp",title:"Budowa garażu",buyer:"",reference:"R",source_url:"https://example.test/tender",published_at:original.published_at};
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"regional",regionalProvince:"PL30",regionalWindow:"d15-22",now:new Date("2026-12-22T21:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok",count:4}],notices:[{...n,external_id:"N",reference:"N"},{...n,external_id:"expired",reference:"X",offer_deadline:"2026-12-21T09:00:00Z"},{...n,external_id:"P",offer_deadline:original.offer_deadline!,latitude:52.808,longitude:17.199,location_accuracy_km:2},{...n,external_id:"U",is_update:true,prior_external_id:"P",revision_key:"U",published_at:"2026-12-19T10:00:00Z",previous_offer_deadline:original.offer_deadline,offer_deadline:"2027-01-03T10:00:00Z"}]}});
    expect(result).toMatchObject({status:"ok",summary:{mode:"regional",province:"PL30",window:"d15-22",created:1,filtered:2,updated:1}});
    expect(claim).toHaveBeenCalledWith("claim_tender_regional_scan",expect.objectContaining({p_province:"PL30",p_window:"d15-22",p_day:"2026-12-22"}));expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({offer_deadline:"2027-01-03T10:00:00.000Z"}));expect(claim).toHaveBeenCalledWith("apply_tender_source_revision",expect.objectContaining({p_declared_deadline:"2027-01-03T10:00:00.000Z"}));expect(calls).toHaveLength(0);
  });
  it("does not load provider data for a duplicate or cooldown regional claim",async()=>{
    const loadFeeds=vi.fn(),from=vi.fn();
    const now=new Date("2026-12-22T21:00:00Z"),input={workspaceId:"workspace",settings:defaults,mode:"regional" as const,regionalProvince:"PL30" as const,now,loadFeeds};
    const rpc=vi.fn().mockResolvedValueOnce({data:{state:"duplicate",run_key:"regional:PL30:2026-12-22",status:"ok",summary:{created:3}},error:null}).mockResolvedValueOnce({data:{state:"provider_cooldown"},error:null});
    createDb.mockReturnValue({rpc,from});
    expect(await runTenderScan(input)).toMatchObject({status:"ok",deduplicated:true,summary:{created:3}});
    expect(await runTenderScan({...input,regionalWindow:"d31-40"})).toMatchObject({status:"skipped",summary:{reason:"provider_cooldown",window:"d31-40"}});
    expect(loadFeeds).not.toHaveBeenCalled();expect(from).not.toHaveBeenCalled();
  });
  it("defers nationwide unknowns and repairs only the existing new candidate with verified coordinates",async()=>{
    const existing={id:"case",external_id:"local",status:"new",updated_at:"stamp",latitude:null,longitude:null};
    const update=query({id:"case"}),audit=query(),done=query();const calls=[query({id:"run"}),query([existing]),update,audit,done];
    createDb.mockReturnValue({from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const n={source:"bzp",reference:"",buyer:"",title:"Budowa garażu",source_url:"https://example.test/tender"};
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"repair",now:new Date("2026-12-22T21:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok",count:2}],notices:[{...n,external_id:"national",title:"Remont obiektu w Pruszkowie",locality_query:"Pruszków"},{...n,external_id:"local",work_location:"Oborniki",latitude:52.652469,longitude:16.841869,location_accuracy_km:2}]}});
    expect(result).toMatchObject({status:"ok",summary:{geolocationUpdated:1,unknownDeferred:1,created:0}});
    expect(update.update).toHaveBeenCalledWith(expect.objectContaining({work_location:"Oborniki",distance_km:expect.any(Number)}));
    expect(update.eq).toHaveBeenCalledWith("workspace_id","workspace");expect(update.eq).toHaveBeenCalledWith("status","new");
    expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({kind:"location_enriched"}));expect(calls).toHaveLength(0);
  });
  it("Wysoka: equivalent offset deadline is not a false change; guarded write retains actual instant",async()=>{
    const prior={id:"wysoka",source:"bzp",external_id:"WYSOKA",reference:"ZP.271.26.2026",revision_key:"V1",status:"formal",offer_deadline:"2026-12-29T10:00:00+01:00",published_at:"2026-12-17T09:00:00Z"};
    const rpc=vi.fn().mockResolvedValue({data:{state:"applied",old_deadline:prior.offer_deadline,new_deadline:"2026-12-29T09:00:00Z"},error:null}),done=query(),calls=[query({id:"run"}),query([prior]),query([prior]),done];
    createDb.mockReturnValue({rpc,from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const n={source:"bzp",external_id:"V2",revision_key:"V2",reference:prior.reference,buyer:"Gmina Wysoka",title:"Zmiana ogłoszenia Wysoka",source_url:"https://ezamowienia.gov.pl/test",prior_external_id:prior.external_id,is_update:true,published_at:"2026-12-22T09:00:00Z",offer_deadline:"2026-12-29T09:00:00Z"};
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"manual",now:new Date("2026-12-24T09:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok",count:1}],notices:[n]}});
    expect(result.summary).toMatchObject({updated:1,revisionConflicts:0});
    expect(rpc).toHaveBeenCalledWith("apply_tender_source_revision",expect.objectContaining({p_expected_deadline:"2026-12-29T10:00:00+01:00",p_expected_revision:"V1"}));expect(result.summary).toMatchObject({highlights:{items:[{deadline:"2026-12-29T09:00:00.000Z"}]}});expect(calls).toHaveLength(0);
  });
  it("Łekno: earlier amendment and manual confirmation cannot roll back the buyer deadline",async()=>{
    const base={id:"lekno",source:"bzp",external_id:"LEKNO",reference:"RI.271.18.2026.FZ",revision_key:"V3",status:"detailed",offer_deadline:"2027-01-05T08:00:00Z",published_at:"2026-12-10T09:00:00Z"};
    const n={source:"bzp",external_id:"V2",revision_key:"V2",reference:base.reference,buyer:"Gmina Wągrowiec",title:"Zmiana Łekno",source_url:"https://ezamowienia.gov.pl/test",prior_external_id:base.external_id,is_update:true,published_at:"2026-12-18T09:00:00Z",previous_offer_deadline:base.offer_deadline,offer_deadline:"2026-12-22T08:00:00Z"};
    const run=async(state:"duplicate"|"conflict")=>{const done=query(),calls=[query({id:"run"}),query([base]),query([base]),done];const rpc=vi.fn().mockResolvedValue({data:{state},error:null});const from=vi.fn((table:string)=>{const q=calls.shift();if(!q)throw new Error("unexpected mutation "+table);return q;});createDb.mockReturnValue({rpc,from});const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"manual",now:new Date("2026-12-24T09:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok",count:1}],notices:[n]}});expect(calls).toHaveLength(0);expect(from.mock.calls.filter(([table])=>table==="tender_cases")).toHaveLength(2);return result;};
    expect((await run("duplicate")).summary).toMatchObject({updated:0,duplicate:1});
    expect(await run("conflict")).toMatchObject({status:"partial",summary:{updated:0,revisionConflicts:1}});
  });
  it("same publication instant with contradictory deadlines and cross-linked references never writes a case",async()=>{
    const a={id:"a",source:"bzp",external_id:"A",reference:"REF-A",revision_key:null,status:"formal",offer_deadline:"2027-01-05T08:00:00Z",published_at:"2026-12-10T09:00:00Z"};
    const b={...a,id:"b",external_id:"B",reference:"REF-B"};
    const n={source:"bzp",external_id:"U1",revision_key:"U1",reference:a.reference,buyer:"Gmina",title:"Zmiana",source_url:"https://ezamowienia.gov.pl/test",prior_external_id:a.external_id,is_update:true,published_at:"2026-12-21T09:00:00Z",offer_deadline:"2027-01-05T08:00:00Z"};
    const notices=[n,{...n,external_id:"U2",revision_key:"U2",published_at:"2026-12-21T10:00:00+01:00",offer_deadline:"2027-01-06T08:00:00Z"},{...n,external_id:"U3",revision_key:"U3",reference:b.reference}];
    const done=query(),calls=[query({id:"run"}),query([a]),query([a,b]),done],from=vi.fn((table:string)=>{const q=calls.shift();if(!q)throw new Error("unexpected mutation "+table);return q;});createDb.mockReturnValue({from});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"manual",now:new Date("2026-12-24T09:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok",count:3}],notices}});
    expect(result).toMatchObject({status:"partial",summary:{updated:0,revisionConflicts:3,unmatchedUpdates:1}});expect(calls).toHaveLength(0);expect(from.mock.calls.filter(([table])=>table==="tender_cases")).toHaveLength(2);
  });

  it("persists exact unmatched BZP/TED observations in the same scan summary, without extra writes",async()=>{
    const done=query(),calls=[query({id:"run"}),query([]),query([]),query([]),query([]),done],from=vi.fn((table:string)=>{const q=calls.shift();if(!q)throw new Error("unexpected query "+table);return q;});
    createDb.mockReturnValue({from});
    const n={source:"bzp",external_id:"2026/BZP 00611217/01",reference:"ocds-148610-281d4877-5efb-4426-9478-aa9b68e03498",title:"Zmiana",buyer:"Gmina",source_url:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2026%2FBZP%2000611217%2F01",prior_external_id:"2026/BZP 00582494/01",is_update:true,published_at:"2026-12-21T09:00:00Z"};
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"repair",now:new Date("2026-12-25T09:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok"},{source:"ted",status:"ok"}],notices:[n,{...n,source:"ted",external_id:"894683-2026",prior_external_id:"893373-2026",reference:"bf74fb1b-b9d6-4986-b927-c070829cff32",source_url:"https://ted.europa.eu/pl/notice/-/detail/894683-2026"}]}});
    expect(result.summary).toMatchObject({unmatchedUpdates:2,unmatchedUpdateLedger:{version:1,total:2,omitted:0,items:[{source:"bzp",number:n.external_id,prior:n.prior_external_id,reason:"not_found"},{source:"ted",number:"894683-2026",prior:"893373-2026",reason:"not_found"}]}});
    expect(done.update).toHaveBeenCalledWith(expect.objectContaining({summary:result.summary}));
    expect(calls).toHaveLength(0);
  });

  it("a concurrent case change yields partial status without a misleading source-change event",async()=>{
    const base={id:"case",source:"bzp",external_id:"P",reference:"R",revision_key:"V1",status:"formal",offer_deadline:"2027-01-05T08:00:00Z",published_at:"2026-12-10T09:00:00Z"};
    const n={source:"bzp",external_id:"V2",revision_key:"V2",reference:base.reference,buyer:"Gmina",title:"Zmiana",source_url:"https://ezamowienia.gov.pl/test",prior_external_id:base.external_id,is_update:true,published_at:"2026-12-22T09:00:00Z",previous_offer_deadline:base.offer_deadline,offer_deadline:"2027-01-06T08:00:00Z"};
    const rpc=vi.fn().mockResolvedValue({data:{state:"conflict"},error:null}),done=query(),calls=[query({id:"run"}),query([base]),query([base]),done];const from=vi.fn((table:string)=>{const q=calls.shift();if(!q)throw new Error("unexpected query "+table);return q;});createDb.mockReturnValue({from,rpc});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"manual",now:new Date("2026-12-24T09:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok",count:1}],notices:[n]}});
    expect(result).toMatchObject({status:"partial",summary:{updated:0,revisionConflicts:1,highlights:{total:0}}});expect(rpc).toHaveBeenCalledWith("apply_tender_source_revision",expect.objectContaining({p_expected_revision:"V1",p_expected_deadline:base.offer_deadline}));expect(calls).toHaveLength(0);
  });

  it("does not call the atomic writer for a disconnected historical BZP deadline",async()=>{
    const base={id:"wysoka",source:"bzp",external_id:"2026/BZP 00562767/01",reference:"ocds-148610-example",revision_key:null,status:"formal",offer_deadline:"2026-12-29T09:00:00Z",published_at:"2026-11-26T13:39:12Z"};
    const n={source:"bzp",external_id:"2026/BZP 00584801/01",revision_key:"2026/BZP 00584801/01",reference:base.reference,buyer:"Gmina Wysoka",title:"Zmiana Wysoka",source_url:"https://ezamowienia.gov.pl/test",prior_external_id:base.external_id,is_update:true,published_at:"2026-12-08T13:08:01Z",previous_offer_deadline:"2026-12-11T09:00:00Z",offer_deadline:"2026-12-18T09:00:00Z"};
    const rpc=vi.fn(),calls=[query({id:"run"}),query([base]),query([base]),query()];
    createDb.mockReturnValue({rpc,from:vi.fn(()=>{const q=calls.shift();if(!q)throw new Error("unexpected query");return q;})});
    const result=await runTenderScan({reprocessExisting:false,workspaceId:"workspace",settings:defaults,mode:"manual",now:new Date("2026-12-24T09:00:00Z"),feeds:{sources:[{source:"bzp",status:"ok",count:1}],notices:[n]}});
    expect(result).toMatchObject({status:"partial",summary:{updated:0,revisionConflicts:1,highlights:{total:0}}});expect(rpc).not.toHaveBeenCalled();expect(calls).toHaveLength(0);
  });

});
