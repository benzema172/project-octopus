import {expect,test,vi} from "vitest";
import {wagrowiecSourceScope,capWagrowiecScope} from "../lib/tenders/wagrowiec-source-scope";
import {fetchTenderFeeds} from "../lib/tenders/scanner";
import {localBipSources,parseLocalBipIndex,scanLocalBipIndexes,localBipCatalog} from "../lib/tenders/local-bip-scan";
const center={center_lat:52.808,center_lon:17.199,radius_km:60},scope=wagrowiecSourceScope([center])!;
test("exact county intersection includes Wałecki and only 21 local county territories",()=>{expect(scope.countyCodes).toHaveLength(21);expect(scope.countyCodes).toContain("3217");expect(scope.provinces).toEqual(["PL30","PL04","PL32"]);expect(scope.nuts).toEqual(expect.arrayContaining(["PL411","PL414","PL415","PL418","PL613","PL617","PL618","PL427"]));expect(wagrowiecSourceScope([{...center,radius_km:10}])?.provinces).toEqual(["PL30"]);expect(capWagrowiecScope({...center,radius_km:150}).radius_km).toBe(60);expect(wagrowiecSourceScope([{...center,center_lat:51}])).toBeNull();});
test("daily BZP and TED queries are source-scoped without national fallback",async()=>{const f=vi.fn(async (url:URL|string,init:RequestInit)=>{if(String(url).includes("api.ted.europa.eu")){const q=JSON.parse(String(init.body)).query;expect(q).toContain("place-of-performance IN (PL411, PL418, PL617, PL414, PL415, PL613, PL618, PL427)");expect(q).not.toContain("IN (POL)");return Response.json({notices:[],totalNoticeCount:0,timedOut:false});}expect(scope.provinces).toContain(new URL(url).searchParams.get("OrganizationProvince"));return Response.json([]);});const r=await fetchTenderFeeds({now:new Date("2026-12-23T19:00Z"),localScope:scope,fetchImpl:f as typeof fetch});expect(r.sources.map(s=>s.status)).toEqual(["ok","ok"]);expect(f).toHaveBeenCalledTimes(10);});
test("rate limit stops all subsequent BZP region streams, without widening scope",async()=>{const f=vi.fn(async()=>new Response(null,{status:429}));const r=await fetchTenderFeeds({localScope:scope,sources:["bzp"],fetchImpl:f as typeof fetch});expect(f).toHaveBeenCalledTimes(1);expect(r.sources[0]).toMatchObject({status:"error",message:expect.stringContaining("429")});});
test("local catalog exact 97 municipalities, active source candidates only from verified links and scope",()=>{expect(Object.keys(localBipCatalog.exactBoundary.areas)).toHaveLength(97);expect(localBipSources(scope).length).toBe(29);expect(localBipSources(wagrowiecSourceScope([{...center,radius_km:10}])!).length).toBeLessThan(29);});
test("BIP index parser keeps links as leads only and ignores far works, scripts, attachment and unrelated hosts",()=>{const s={id:"x",name:"Gmina Test",procurementUrl:"https://bip.example.org/zamowienia"};const html=`<a href="/article/1">Przebudowa wodociągu w Łeknie, powiat wągrowiecki</a><a href="/article/2">Modernizacja budynku w mieście Kaliszu</a><script><a href="/fake">Remont budynku w Wągrowcu</a></script><a href="https://evil.example/">Budowa szkoły w Wągrowcu</a><a href="/foo.pdf">Remont szkoły w Wągrowcu</a><a href="https://platformazakupowa.pl/transakcja/1">Budowa garażu</a>`;const r=parseLocalBipIndex(html,s,scope);expect(r.leads).toHaveLength(2);expect(r.leads[0]).toMatchObject({location:"inside",workLocation:"Łekno"});expect(r.leads[1]).toMatchObject({location:"unknown",workLocation:null});expect(r.hasPlatformLink).toBe(true);});
test("one bounded read per approved official index; no link-out follow",async()=>{const f=vi.fn(async(url:URL|string)=>{void url;return new Response('<a href="https://platformazakupowa.pl/transakcja/1">Budowa garażu</a>',{headers:{"content-type":"text/html"}});});const r=await scanLocalBipIndexes(scope,new Date("2026-12-23T19:00Z"),f as typeof fetch);expect(f).toHaveBeenCalledTimes(localBipSources(scope).length);expect(f.mock.calls.every(c=>!String(c[0]).includes("platformazakupowa.pl"))).toBe(true);expect(r.results.every(x=>x.status==="checked"&&x.hasPlatformLink)).toBe(true);expect(r.leads).toHaveLength(1);});

test("weekly generic BIP plan indexes accept exact visible official versions and reject guessed or hidden refs",async()=>{const {localPlanIndexSources,localPlanIndexCandidates,localPlanYearPages}=await import("../lib/tenders/local-bip-plan-index");const sources=localPlanIndexSources(scope);expect(sources.length).toBe(35);const s=sources[0];const url=new URL('/plan-postepowan-2027',s.url).href;const html=`<a href="/files/2026_bzp_00008120_03_p.pdf">Plan</a><a href="${url}">Plan postępowań na rok 2027</a><a href="https://evil.example/plan-2027">Plan postępowań 2027</a><script><a href="/2026_bzp_99999999_02_p.pdf">Plan</a></script>`;expect(localPlanIndexCandidates(html,s,s.url,2026)).toMatchObject([{ref:"2026/BZP 00008120/03/P",sourceId:s.id}]);expect(localPlanYearPages(html,s,2026)).toEqual([url]);});

test("canonical BZP query references decode spaces and contradictory version evidence is rejected",async()=>{const {localPlanIndexSources,localPlanIndexCandidates}=await import("../lib/tenders/local-bip-plan-index");const s=localPlanIndexSources(scope)[0];const link="https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00008120%2F03%2FP";expect(localPlanIndexCandidates(`<a href="${link}">Plan</a>`,s,s.url,2026)).toMatchObject([{ref:"2026/BZP 00008120/03/P"}]);expect(localPlanIndexCandidates(`<a href="${link}">2026/BZP 00008120/04/P</a>`,s,s.url,2026)).toEqual([]);});

test("BIP filters clear administrative links, awards and expired explicit deadlines but keeps uncertain genuine works",()=>{
 const s={id:"x",name:"Gmina",procurementUrl:"https://bip.example.org/zamowienia"};
 const titles=["Decyzje o ustaleniu warunków zabudowy i zagospodarowania terenu","Gminny Program Rewitalizacji","Dotacja celowa na dofinansowanie budowy przydomowej oczyszczalni ścieków","Zgłoszenie budowy / zgłoszenie wykonywania robót budowlanych","Budowa przydomowych oczyszczalni ścieków. OGŁOSZENIE O ZAMIARZE ZAWARCIA UMOWY","Modernizacja budynku w Łeknie, termin składania ofert: 07.12.2026","Remont budynku w Łeknie, termin składania ofert: 05.01.2027","Budowa obiektu w Łeknie, ogłoszenie nr 2023/10","Modernizacja budynku w Łeknie - termin składania ofert: 31.02.2027","Modernizacja szkoły w Łeknie, termin składania ofert: 24.12.2026","Wykonanie dokumentacji projektowo-kosztorysowej sali w Łopuchowie - Nowy termin składania propozycji cenowych: 7 grudnia 2026 r. do godz. 12:00"];
 const out=parseLocalBipIndex(titles.map((t,i)=>'<a href="/article/'+i+'">'+t+'</a>').join(""),s,scope,new Date("2026-12-24T19:00Z"));
 expect(out.excludedNonProcurement).toBe(4);expect(out.excludedClosed).toBe(3); expect(out.leads).toHaveLength(4);
 expect(out.leads.find(l=>l.url.endsWith("/6"))).toMatchObject({deadlineDate:"2027-01-05",deadlineEvidence:"termin składania ofert: 05.01.2027"});
 expect(out.leads.find(l=>l.url.endsWith("/7"))?.deadlineDate).toBeUndefined();
 expect(out.leads.find(l=>l.url.endsWith("/8"))?.deadlineDate).toBeUndefined();
 expect(out.leads.find(l=>l.url.endsWith("/9"))?.deadlineDate).toBe("2026-12-24");
});

test("BIP row evidence is single-link, explicit, non-hidden, and isolated from adjacent rows",()=>{
 const s={id:"x",name:"Gmina",procurementUrl:"https://bip.example.org/zamowienia"};
 const row=(id:string,title:string,evidence:string)=>'<tr><td><a href="/article/'+id+'">'+title+'</a></td><td>'+evidence+'</td></tr>';
 const title="Remont budynku w Łeknie";
 const html='<table>'+row("expired",title,"Termin składania ofert: 23.12.2026")+row("future",title,"Termin składania ofert: 5 stycznia 2027")+row("closed",title,"Status: Unieważnione")+row("publication",title,"Data publikacji: 01.01.2020")+row("conflict",title+" termin składania ofert: 05.01.2027","Termin składania ofert: 21.12.2026")+row("hidden",title,'<span hidden>Termin składania ofert: 23.12.2026</span>')+row("multi",title,'<a href="/files/a.pdf">Załącznik</a> Termin składania ofert: 23.12.2026')+'</table>';
 const out=parseLocalBipIndex(html,s,scope,new Date("2026-12-24T19:00Z"));
 expect(out.excludedClosed).toBe(2);expect(out.leads).toHaveLength(5);
 expect(out.leads.find(l=>l.url.endsWith("/future"))).toMatchObject({deadlineDate:"2027-01-05",deadlineSource:"row"});
 for(const name of ["publication","conflict","hidden","multi"])expect(out.leads.find(l=>l.url.endsWith("/"+name))?.deadlineDate).toBeUndefined();
});

test("BIP limited index prioritizes explicit viable deadline before date-unknown leads without following cards",()=>{
 const s={id:"x",name:"Gmina",procurementUrl:"https://bip.example.org/zamowienia"};
 const raw=Array.from({length:15},(_,i)=>'<a href="/article/'+i+'">Remont budynku w Łeknie '+i+'</a>').join("")+'<a href="/future">Budowa budynku w Łeknie termin składania ofert: 05.01.2027</a><script><a href="/hidden">Remont budynku w Łeknie termin składania ofert: 05.01.2027</a>';
 const out=parseLocalBipIndex(raw,s,scope,new Date("2026-12-24T19:00Z"));
 expect(out.limited).toBe(true);expect(out.leads).toHaveLength(12);expect(out.leads[0].url.endsWith("/future")).toBe(true);expect(out.leads.some(l=>l.url.endsWith("/hidden"))).toBe(false);
});

test("BIP archive quarantine is bounded, reversible by current evidence, and separate from closed entries",()=>{
 const source={id:"x",name:"BIP test",procurementUrl:"https://bip.example.org/zamowienia"};
 const link=(id:string,title="Remont budynku w Łeknie")=>'<a href="/article/'+id+'">'+title+'</a>';
 const row=(id:string,fields:string,title?:string)=>'<tr><td>'+link(id,title)+'</td>'+fields+'</tr>';
 const html='<section><h2>Zamówienia publiczne – 2020</h2>'+link("old")+link("future","Remont budynku w Łeknie termin składania ofert: 05.01.2027")+link("bad","Remont budynku w Łeknie termin składania ofert: 31.02.2027")+'</section>'+
 '<section aria-label="Archiwum postępowań"><ul><li>'+link("archive")+'</li><li>'+link("duplicate")+'</li></ul></section>'+
 '<section><h2>Aktualne postępowania</h2>'+link("duplicate")+link("next")+'</section>'+
 '<table>'+row("award","<td>Data rozstrzygnięcia: 21.02.2018</td>")+row("publication","<td>Data publikacji: 01.01.2020</td>")+row("archived-row","<td>Status: Archiwalne</td>")+row("contrary","<td>Status: Zakończone</td><td>Termin składania ofert: 05.01.2027</td>")+row("bare","<td>21.02.2018</td>")+'</table>';
 const out=parseLocalBipIndex(html,source,scope,new Date("2026-12-27T09:00Z"));
 expect(out.excludedArchived).toBe(3);expect(out.excludedClosed).toBe(1);
 expect(out.archiveEvidence.map(x=>x.url.split("/").at(-1)).sort()).toEqual(["archive","archived-row","old"]);
 expect(out.archiveEvidence[0].evidence).toContain("2020");
 expect(out.leads.map(x=>x.url.split("/").at(-1)).sort()).toEqual(["bad","bare","contrary","duplicate","future","next","publication"]);
});

test("BIP uncertain archive context does not hide live or ambiguous work",()=>{
 const source={id:"x",name:"BIP test",procurementUrl:"https://bip.example.org/zamowienia"};
 const link=(id:string)=>'<a href="/article/'+id+'">Remont budynku w Łeknie</a>';
 const html='<section><h2>2020</h2>'+link("bareyear")+'</section>'+
 '<section><h2>Zamówienia publiczne 2025</h2>'+link("recent")+'</section>'+
 '<section><h2>Archiwum</h2><section><h3>Aktualne</h3>'+link("nested")+'</section></section>'+
 '<section><h2>Archiwum</h2><p>Termin składania ofert: 05.01.2027</p>'+link("orphan")+'</section>'+
 '<section><h2>Archiwum</h2><table><tr><td>'+link("multi")+'</td><td><a href="/plik.pdf">Załącznik</a> Termin składania ofert: 05.01.2027</td></tr></table></section>'+
 '<div hidden><section><h2>Archiwum</h2>'+link("hidden")+'</section></div>'+
 '<section><h2>Archiwum 2027</h2>'+link("futurearchive")+'</section>'+
 '<section><h2>Archiwum</h2>'+link("malformed")+'</div>';
 const out=parseLocalBipIndex(html,source,scope,new Date("2026-12-27T09:00Z"));
 expect(out.excludedArchived).toBe(0);
 expect(out.leads).toHaveLength(8);
});

test("numbered council interpellations and environmental decision cards from actual BIP indexes are not procurement leads",()=>{
 const now=new Date("2026-12-29T19:00Z");
 const rogozno={id:"111150",name:"Urząd Miejski w Rogoźnie",procurementUrl:"https://bip.rogozno.pl/zamowienia-publiczne.html"};
 const ryczywol={id:"138911",name:"Urząd Gminy Ryczywół",procurementUrl:"https://bip.ryczywol.pl/przetargi.html"};
 const r=parseLocalBipIndex('<a href="/interpelacja-82019-budowa-oswietlenia-w-miejscowosci-boguniewo.html">Interpelacja 8/2019 - Budowa oświetlenia w miejscowości Boguniewo</a><a href="/remont">Remont oświetlenia w Boguniewie</a><a href="/zamowienie-12">Budowa oświetlenia w Boguniewie – w nawiązaniu do interpelacji 8/2019</a>',rogozno,scope,now);
 expect(r.excludedNonProcurement).toBe(1);
 expect(r.leads.map(x=>x.url).sort()).toEqual(["https://bip.rogozno.pl/remont","https://bip.rogozno.pl/zamowienie-12"]);
 const s=parseLocalBipIndex('<a href="/os622012020.html">OŚ.6220.1.2020- budowa 2 budynków inwentarskich na dz.100/3 i 100/1 w Tłukawach</a><a href="/zamowienie-13">OŚ.271.1.2026 – Budowa kanalizacji sanitarnej w Tłukawach</a><a href="/zamowienie-14">Budowa budynku w Tłukawach (decyzja OŚ.6220.1.2020)</a>',ryczywol,scope,now);
 expect(s.excludedNonProcurement).toBe(1);
 expect(s.leads.map(x=>x.url).sort()).toEqual(["https://bip.ryczywol.pl/zamowienie-13","https://bip.ryczywol.pl/zamowienie-14"]);
});

test("Ryczywół historical year navigation and exact mirrored year links are quarantined without hiding current leads",()=>{
 const source={id:"138911",name:"Urząd Gminy Ryczywół",procurementUrl:"https://bip.ryczywol.pl/przetargi.html"},now=new Date("2026-12-29T19:00Z");
 const old='<li class="level3"><a href="/poprawa-infrastruktury-drogowej-poprzez-przebudowe-chodnika-na-ul-marcinkowskiego-w-ryczywole-etap-i.html" aria-label="Przebudowa chodnika"><span>Poprawa infrastruktury drogowej poprzez przebudowę chodnika na ul. Marcinkowskiego w Ryczywole – etap II</span></a></li>';
 const lipa='<li class="level3"><a href="/zagospodarowanie-terenu-wokol-sali-wiejskiej-realizacja-projektu-sala-pod-lipa.html"><span>Zagospodarowanie terenu wokół Sali wiejskiej – realizacja projektu Sala pod Lipą</span></a></li>';
 const card=(url:string,title="Remont budynku w Łeknie")=>`<li><a href="/${url}">${title}</a></li>`;
 const yr=(y:string,href:string,content:string)=>`<li class="level2 expand"><a href="/${href}" aria-label="${y} rok"><span>${y} rok</span></a><ul class="-hide level3">${content}</ul></li>`;
 const hist=yr("2020","2020rok.html",old+lipa+card("duplicate")+card("future","Budowa budynku w Łeknie termin składania ofert: 05.01.2027"));
 const main=`<ul><li class="level1 expand"><a href="/zamowienia-publiczne-ponizej-30-tys-euro.html"><span>Zamówienia Publiczne poniżej 170 000 zł</span></a><ul>${hist}${yr("2026","2026rok.html",card("current"))}</ul></li></ul>`;
 const html=main+`<div><ul>${hist}${yr("2020","999-2020rok.html",card("unproven"))}</ul></div><ul>${card("duplicate")}</ul>`;
 const out=parseLocalBipIndex(html,source,scope,now);
 expect(out.excludedArchived).toBe(2);expect(out.archiveEvidence.every(e=>e.evidence==="Menu zamówień Ryczywołu: 2020 rok")).toBe(true);
 expect(out.leads.map(e=>e.url.split('/').at(-1)).sort()).toEqual(["current","duplicate","future","unproven"]);
 expect(parseLocalBipIndex(hist,source,scope,now).excludedArchived).toBe(0);
 expect(parseLocalBipIndex(main,{...source,procurementUrl:"https://bip.example.org/przetargi.html"},scope,now).excludedArchived).toBe(0);
});

test("Ryczywół administrative decision card slugs must match the complete title reference, not a quoted procurement reference",()=>{
 const source={id:"138911",name:"Urząd Gminy Ryczywół",procurementUrl:"https://bip.ryczywol.pl/przetargi.html"},now=new Date("2026-12-29T19:00Z");
 const entries=[
 ["os622052020-rozbudowa-drogi-powiatowej-2019p-gorzewo-ryczywol.html","OŚ.6220.5.2020 Rozbudowa drogi powiatowej 2019P Gorzewo-Ryczywół"],
 ["os622032020-budowa-elektrowni-fotowoltaicznej-w-lipie.html","OŚ.6220.3.2020 - budowa elektrowni fotowoltaicznej w Lipie"],
 ["rir6733112020-budowa-sieci-kanalizacji-sanitarnej-ze-zbiornikiem-bezodplywowym-w-m-tlukawy.html","RIR.6733.11.2020 Budowa sieci kanalizacji sanitarnej ze zbiornikiem bezodpływowym w m. Tłukawy"],
 ["os622062019-rozbudowa-budynki-inwentarskiego-na-dz-nr-19711972359-i-360-w-tlukawach.html","OŚ.6220.6.2019 Rozbudowa budynku inwentarskiego na dz. nr 197/1,197/2,359 i 360 w Tłukawach"],
 ["os622052021-rozbudowa-drogi.html","OŚ.6220.5.2020 Rozbudowa drogi powiatowej w Ryczywole"],
 ["rir6733112020-budowa-sieci.html","RIR.271.11.2020 Budowa kanalizacji sanitarnej w Tłukawach"],
 ["przetarg-1","Budowa kanalizacji w Tłukawach według decyzji RIR.6733.11.2020"],
 ["os6220520207-rozbudowa-drogi.html","OŚ.6220.5.2020 Rozbudowa drogi powiatowej w Ryczywole"],
 ];
 const markup=entries.map(([url,label])=>`<a href="/${url}">${label}</a>`).join("");
 const out=parseLocalBipIndex(markup,source,scope,now);
 expect(out.excludedNonProcurement).toBe(4);
 expect(out.leads.map(x=>x.url.split("/").at(-1)).sort()).toEqual(entries.slice(4).map(x=>x[0]).sort());
});

test("Ryczywół bare 2020rok content duplicates require exact same-year procurement menu card proof",()=>{
 const source={id:"138911",name:"Urząd Gminy Ryczywół",procurementUrl:"https://bip.ryczywol.pl/przetargi.html"},now=new Date("2026-12-29T19:00Z");
 const lipie="przebudowa-i-rozbudowa-budynku-swietlicy-wiejskiej-w-lipie-etap-iii-budowa-szatni-kontenerowej.html";
 const title="Przebudowa i rozbudowa budynku świetlicy wiejskiej w Lipie - etap III - budowa szatni kontenerowej";
 const row=(url:string,label=title)=>`<li><a href="/${url}">${label}</a></li>`;
 const year=(label:string,rows:string)=>`<li><a href="/${label}rok.html"><span>${label} rok</span></a><ul>${rows}</ul></li>`;
 const menu=(rows:string,parent="/przetargi.html",label="Przetargi")=>`<ul><li><a href="${parent}"><span>${label}</span></a><ul>${rows}</ul></li></ul>`;
 const historical=menu(year("2020",row(lipie,title+".")));
 // Exact visible structure and document identity from official index SHA-256 e288b28f6b0e671080c6f1ffd84a5c9b7339703ae3f87c73b6acabd36fcab9f2.
 const content=(rows:string,label="2020rok:")=>`<div class="site wysiwyg -clearafter"><h6>${label}</h6><ul>${rows}</ul></div>`;
 const out=parseLocalBipIndex(historical+content(row(lipie)+row("new","Budowa kanalizacji w Łeknie")),source,scope,now);
 expect(out.leads.map(x=>x.url.split("/").at(-1))).toEqual(["new"]);
 expect(out.excludedArchived).toBe(1);expect(out.archiveEvidence[0]).toMatchObject({url:"https://bip.ryczywol.pl/"+lipie,evidence:"Treść indeksu Ryczywołu: 2020 rok (zgodna karta w menu zamówień)"});
 const preserve=[
  historical+content(row(lipie))+`<section><h2>Aktualne</h2>${row(lipie)}</section>`,
  historical+content(row(lipie,"Remont świetlicy w Lipie – nowe postępowanie")),
  historical+content(row(lipie),"2021rok:"),
  historical+content(row(lipie),"2025rok:"),
  historical+content(row(lipie),"2027rok:"),
  historical+content(row(lipie,title+" termin składania ofert: 05.01.2027")),
  historical+content(row(lipie,title+" termin składania ofert: 31.02.2027")),
  menu(year("2020",row(lipie,title+" termin składania ofert: 05.01.2027")))+content(row(lipie,title+" termin składania ofert: 05.01.2027")),
  menu(year("2020",row(lipie,title+" termin składania ofert: 31.02.2027")))+content(row(lipie,title+" termin składania ofert: 31.02.2027")),
  menu(year("2020",`<li><a href="/section">Inne</a><ul>${row(lipie,title+".")}</ul></li>`))+content(row(lipie)),
  historical+content(`<li><a href="/${lipie}">${title}</a> <a href="/new">Budowa kanalizacji w Łeknie</a></li>`),
  historical+content(row(lipie))+`<section><h2>Aktualne</h2>${row(lipie,title+" termin składania ofert: 05.01.2027")}</section>`,
  menu(year("2020",row(lipie,title+".")),"/zamowienia-publiczne-ponizej-30-tys-euro.html","Zamówienia Publiczne poniżej 170 000 zł")+content(row(lipie)),
  year("2020",row(lipie,title+"."))+content(row(lipie)),
  historical+`<div class="content"><h6>2020rok:</h6><ul>${row(lipie)}</ul></div>`,
  historical+`<div class="site wysiwyg -clearafter"><h6>2020rok:</h6><ul>${row(lipie)}</ul><h6>Aktualne</h6></div>`,
  historical+`<div class="site wysiwyg -clearafter"><h6>2020rok:</h6><p>Termin składania ofert: 05.01.2027</p><ul>${row(lipie)}</ul></div>`,
 ];
 for(const markup of preserve)expect(parseLocalBipIndex(markup,source,scope,now).leads.some(x=>x.url.endsWith(lipie)),markup.slice(-400)).toBe(true);
 expect(parseLocalBipIndex(historical+content(row(lipie)),{...source,procurementUrl:"https://bip.example.org/przetargi.html"},scope,now).leads.some(x=>x.url.endsWith(lipie))).toBe(true);
});
