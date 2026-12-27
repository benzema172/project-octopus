import {describe,it,expect,vi} from "vitest";
import {exactBzpSelection,fetchExactBzpNotice,exactParcelCandidate,fetchExactParcelEvidence,prepareExactBzpDraft,fetchExactBzpDraft} from "../lib/tenders/bzp-recovery-live";
import {defaults} from "../lib/tenders/policy";
import type {BzpRecoveryInput} from "../lib/tenders/bzp-recovery";
const now=new Date("2026-12-24T12:00:00Z");
const profile={...defaults,enabled:true,sources:["bzp"],radius_km:60,updated_at:"2026-12-23T12:00:00Z"};
const selection={number:"2026/BZP 00562767/01",day:"2026-11-26"};
const reference="ocds-148610-232729f6-e399-4e44-aaf5-20aa40b8c89b";
const title="Budowa boiska w gminie Wysoka – poprawa warunków rozwoju";
const base={noticeNumber:selection.number,noticeType:"ContractNotice",objectId:"08df4bc2-a819-f223-9ef4-5c0001e7ffce",tenderId:reference,organizationName:"Gmina Wysoka",orderObject:title,publicationDate:"2026-11-26T13:39:12Z",submittingOffersDate:"2026-12-11T09:00:00Z",cpvCode:"45212200-8",htmlBody:'<p>Ogłoszenie nr 2026/BZP 00562767 z dnia 2026-11-26</p><p>Identyfikator postępowania: '+reference+'</p><p>4.2.2.) Krótki opis przedmiotu zamówienia: Inwestycja zlokalizowana jest w Wysokiej na działce o numerze ewidencyjnym 157 (obręb ewidencyjny: Wysoczka).</p><p>4.2.3.) Główny kod CPV: 45212200-8</p><p>8.1.) Termin składania ofert: 2026-12-11 10:00</p>'};
const original=(row:Record<string,unknown>=base):BzpRecoveryInput=>({number:selection.number,body:Buffer.from(JSON.stringify([row]))});
const current={...base,submittingOffersDate:"2026-12-29T09:00:00Z"};
const change={...base,noticeNumber:"2026/BZP 00603674/01",noticeType:"NoticeUpdateNotice",objectId:"08df5c26-c8cb-bd0d-2a2b-3b0001da8a77",publicationDate:"2026-12-17T10:16:15Z",submittingOffersDate:null,htmlBody:"<p>Ogłoszenie nr 2026/BZP 00603674 z dnia 2026-12-17</p><p>Numer zmienianego ogłoszenia w BZP: 2026/BZP 00562767</p><p>3.3.) Identyfikator ostatniej wersji zmienianego ogłoszenia: 01</p><p>Identyfikator sekcji zmienianego ogłoszenia: SEKCJA VIII - PROCEDURA</p><p>8.1. Termin składania ofert Przed zmianą: 2026-12-11 10:00 Po zmianie: 2026-12-29 10:00</p>"};
const changeInput={number:change.noticeNumber,body:Buffer.from(JSON.stringify([change]))};
const parcelId="301909_5.0012.157";
const body="1\n"+parcelId+"|wielkopolskie|powiat pilski|Wysoka|Wysoczka|157|SRID=4326;POLYGON((17.097 53.180,17.098 53.180,17.098 53.181,17.097 53.181,17.097 53.180))|EGiB\n";
const plain=(text:string)=>new Response(text,{headers:{"content-type":"text/plain; charset=utf-8"}});
describe("Exact authenticated BZP recovery helpers",()=>{
 it("constructs one fixed exact notice GET, checks number, publication day and bounded JSON",async()=>{
  const fetcher=vi.fn(async()=>Response.json([base]));
  expect(await fetchExactBzpNotice(selection,"ContractNotice",fetcher,now)).toMatchObject({number:selection.number});
  expect(fetcher).toHaveBeenCalledTimes(1);const [url,opts]=(fetcher.mock.calls as unknown as [URL,RequestInit][])[0];
  expect(url.origin+url.pathname).toBe("https://ezamowienia.gov.pl/mo-board/api/v1/notice");expect(url.searchParams.get("NoticeNumber")).toBe(selection.number);
  expect(url.searchParams.get("PageSize")).toBe("2");expect(opts.redirect).toBe("error");expect(opts.credentials).toBe("omit");
  await expect(fetchExactBzpNotice({...selection,day:"2026-11-27"},"ContractNotice",fetcher,now)).rejects.toThrow();
  const refused=vi.fn(async()=>new Response("limit",{status:403}));await expect(fetchExactBzpNotice(selection,"ContractNotice",refused,now)).rejects.toThrow();expect(refused).toHaveBeenCalledTimes(1);
  await expect(fetchExactBzpNotice(selection,"ContractNotice",async()=>Response.json([base,base]),now)).rejects.toThrow();
 });
 it("validates exact selection and refuses arbitrary URLs, duplicates or future dates",()=>{
  expect(exactBzpSelection({original:selection,changes:[],parcelId},now)).toMatchObject({parcelId});
  for(const s of [{original:{...selection,url:"https://evil.test"},changes:[]},{original:selection,changes:[selection]},{original:{...selection,day:"2027-01-01"},changes:[]},{original:selection,changes:[],parcelId:"https://evil.test"}])expect(()=>exactBzpSelection(s,now)).toThrow();
 });
 it("only requests an exact cadastral ID matching the explicit worksite municipality and plot",async()=>{
  expect(exactParcelCandidate(original(),parcelId)).toMatchObject({hint:{commune:"Wysoka",region:"Wysoczka",parcel:"157"}});
  expect(()=>exactParcelCandidate(original(),"302103_5.0011.157")).toThrow(/gminie/);
  const fetcher=vi.fn(async()=>plain(body));
  const evidence=await fetchExactParcelEvidence(original(current),parcelId,fetcher);
  expect(evidence.point).toMatchObject({status:"located",id:parcelId});
  expect(fetcher).toHaveBeenCalledTimes(1);const [url]=(fetcher.mock.calls as unknown as [URL][])[0];expect(url.hostname).toBe("uldk.gugik.gov.pl");expect(url.searchParams.get("id")).toBe(parcelId);
  await expect(fetchExactParcelEvidence(original(current),parcelId,async()=>plain(body.replace("Wysoczka","Inny obręb")))).rejects.toThrow();
  await expect(fetchExactParcelEvidence(original(current),"302103_5.0011.157",fetcher)).rejects.toThrow();expect(fetcher).toHaveBeenCalledTimes(1);
  const draft=prepareExactBzpDraft(original(current),[changeInput],profile,evidence,now);
  expect(draft).toMatchObject({effectiveDeadline:"2026-12-29T09:00:00.000Z",mode:"exact_provider_preview",distanceKm:expect.any(Number),parcel:{id:parcelId},digest:expect.stringMatching(/^[a-f0-9]{64}$/)});
  expect(()=>prepareExactBzpDraft(original(current),[changeInput],{...profile,radius_km:20},evidence,now)).toThrow(/promieniu/);
  expect(()=>prepareExactBzpDraft(original(current),[changeInput],profile,null,now)).toThrow(/weryfikacji/);
  const changedScope={number:change.noticeNumber,body:Buffer.from(JSON.stringify([{...change,htmlBody:change.htmlBody.replace("SEKCJA VIII - PROCEDURA","SEKCJA IV - PRZEDMIOT ZAMÓWIENIA")}]))};
  expect(()=>prepareExactBzpDraft(original(current),[changedScope],profile,evidence,now)).toThrow(/zakresu/);
 });
 it("accepts one exact plot, locality and municipality explicitly stated in the works description, not the buyer or guessed title",async()=>{
  const plot="302805_5.0008.77/10";const phrase="Przedmiotem zamówienia jest rozbudowa stacji uzdatniania wody w Jabłkowie przewidzianej do realizacji na terenie dz. nr ewid. 77/10 w m. Jabłkowo, gmina Skoki, zatwierdzonej decyzją o pozwoleniu na budowę.";
  const row={...base,orderObject:"Rozbudowa stacji uzdatniania wody w Jabłkowie",organizationName:"Gmina Skoki",htmlBody:base.htmlBody.replace(/Inwestycja zlokalizowana.*?Wysoczka\)\./,phrase)};
  expect(exactParcelCandidate(original(row),plot)).toMatchObject({hint:{commune:"Skoki",region:"Jabłkowo",parcel:"77/10"}});
  const evidenceBody="1\n"+plot+"|wielkopolskie|powiat wągrowiecki|Skoki|Jabłkowo|77/10|SRID=4326;POLYGON((17.270 52.710,17.271 52.710,17.271 52.711,17.270 52.711,17.270 52.710))|EGiB\n";
  expect((await fetchExactParcelEvidence(original(row),plot,async()=>plain(evidenceBody))).point).toMatchObject({status:"located",id:plot});
  await expect(fetchExactParcelEvidence(original(row),plot,async()=>plain(evidenceBody.replace("|Jabłkowo|","|Wdzydze|")))).rejects.toThrow();
  expect(()=>exactParcelCandidate(original(row),"301909_5.0012.77/10")).toThrow(/gminie/);
  for(const changed of [phrase.replace("77/10 w", "77/10 i 77/11 w"),phrase+" Kolejne roboty na działce nr 78/1.",phrase.replace(", gmina Skoki,",","),phrase.replace("dz. nr ewid. 77/10", "dz. nr ewid. 78/10")])expect(()=>exactParcelCandidate(original({...row,htmlBody:row.htmlBody.replace(phrase,changed)}),plot)).toThrow();
  expect(()=>exactParcelCandidate(original({...row,orderObject:"Roboty w gminie Wysoka – projekt"}),plot)).toThrow();
 });
 it("runs a bounded exact preview, stops on a wrong parcel before additional requests",async()=>{
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>{const url=new URL(String(input));return url.hostname==="uldk.gugik.gov.pl"?plain(body):Response.json(url.searchParams.get("NoticeNumber")===selection.number?[current]:[change]);});
  const picked={original:selection,changes:[{number:change.noticeNumber,day:"2026-12-17"}],parcelId};
  expect(await fetchExactBzpDraft(picked,profile,fetcher,now)).toMatchObject({effectiveDeadline:"2026-12-29T09:00:00.000Z"});
  expect(fetcher).toHaveBeenCalledTimes(3);
  const none=vi.fn(async()=>Response.json([current]));
  await expect(fetchExactBzpDraft(picked,{...profile,enabled:false},none,now)).rejects.toThrow();expect(none).not.toHaveBeenCalled();
  await expect(fetchExactBzpDraft({...picked,parcelId:"302103_5.0011.157"},profile,none,now)).rejects.toThrow();expect(none).toHaveBeenCalledTimes(1);
 });

});
