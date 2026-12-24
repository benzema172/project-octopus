import {describe,it,expect} from "vitest";
import {reviewBzpRecovery,type BzpRecoveryInput} from "../lib/tenders/bzp-recovery";
import {extractBzpWorksite} from "../lib/tenders/scanner";
const now=new Date("2026-12-24T12:00:00Z");
const reference="ocds-148610-281d4877-5efb-4426-9478-aa9b68e03498";
const location="Gmina Wągrowiec Powiat Wągrowiecki Województwo Wielkopolskie miejscowość - Łekno ul. W. Janta – Połczyńskiego";
const baseRow={noticeType:"ContractNotice",noticeNumber:"2026/BZP 00582494/01",objectId:"08df547b-79ad-68f0-70de-230001fc4e2a",tenderId:reference,organizationName:"Gmina Wągrowiec",orderObject:"Przebudowa ulicy w Łeknie",publicationDate:"2026-12-07T16:02:20.8820946Z",submittingOffersDate:"2027-01-05T08:00:00Z",cpvCode:"45231300-8",htmlBody:'<p>Ogłoszenie nr 2026/BZP 00582494 z dnia 2026-12-07</p><p>Identyfikator postępowania: '+reference+'</p><p>4.2.2.) Krótki opis przedmiotu zamówienia: Miejsce realizacji zamówienia: '+location+'</p><p>4.2.3.) Główny kod CPV: 45231300-8</p><p>8.1.) Termin składania ofert: 2026-12-22 09:00</p>'};
const changeRow={...baseRow,noticeType:"NoticeUpdateNotice",noticeNumber:"2026/BZP 00611217/01",objectId:"08df5f7f-6ddc-dcdf-2a2b-3b0001dab38e",publicationDate:"2026-12-21T16:28:21.8430165Z",submittingOffersDate:null,cpvCode:"",htmlBody:"<p>Ogłoszenie nr 2026/BZP 00611217 z dnia 2026-12-21</p><p>Numer zmienianego ogłoszenia w BZP: 2026/BZP 00582494</p><p>3.3.) Identyfikator ostatniej wersji zmienianego ogłoszenia: 01</p><p>8.1. Termin składania ofert Przed zmianą: 2026-12-22 09:00 Po zmianie: 2027-01-05 09:00</p>"};
const input=(row:Record<string,unknown>,number=String(row.noticeNumber)):BzpRecoveryInput=>({number,body:Buffer.from(JSON.stringify([row]))});
describe("Exact offline BZP recovery",()=>{
 it("distinguishes the original HTML deadline from today's API deadline and checks the linked chain",()=>{
  const result=reviewBzpRecovery(input(baseRow),[input(changeRow)],now);
  expect(result).toMatchObject({mode:"offline_review_only",effectiveDeadline:"2027-01-05T08:00:00.000Z",disposition:"review_original",original:{historicalDeadline:"2026-12-22T08:00:00.000Z"},location:{name:"Łekno",range:"inside",registry:expect.stringContaining("0531909")}});
  expect(result.revisions[0]).toMatchObject({before:"2026-12-22T08:00:00.000Z",after:"2027-01-05T08:00:00.000Z",sha256:expect.stringMatching(/^[a-f0-9]{64}$/)});
 });
 it("rejects incomplete or disconnected chains even when the API deadline is current",()=>{
  expect(()=>reviewBzpRecovery(input(baseRow),[],now)).toThrow(/Łańcuch/);
  expect(()=>reviewBzpRecovery(input(baseRow),[input({...changeRow,htmlBody:changeRow.htmlBody.replace("2026-12-22 09:00","2026-12-23 09:00")})],now)).toThrow(/ciągłości/);
  expect(()=>reviewBzpRecovery(input(baseRow),[input({...changeRow,tenderId:"ocds-148610-11111111-2222-3333-4444-555555555555"})],now)).toThrow(/procedury/);
 });
 it("rejects wrong input number, duplicate rows, hidden change and future publication",()=>{
  expect(()=>reviewBzpRecovery(input(baseRow,"2026/BZP 00000001/01"),[],now)).toThrow();
  expect(()=>reviewBzpRecovery({number:baseRow.noticeNumber,body:Buffer.from(JSON.stringify([baseRow,baseRow]))},[],now)).toThrow();
  expect(()=>reviewBzpRecovery(input(baseRow),[input({...changeRow,htmlBody:changeRow.htmlBody.replace("<p>8.1.","<script>8.1.").replace("09:00</p>","09:00</script>")})],now)).toThrow();
  expect(()=>reviewBzpRecovery(input(baseRow),[input({...changeRow,publicationDate:"2026-12-25T10:00:00Z",htmlBody:changeRow.htmlBody.replace("z dnia 2026-12-21","z dnia 2026-12-25")})],now)).toThrow();
 });
 it("refuses ambiguous or contradictory places; administrative prefix alone is not a site",()=>{
  const work=(field:string)=>extractBzpWorksite("Budowa sieci","4.2.2.) Krótki opis przedmiotu zamówienia: Miejsce realizacji zamówienia: "+field+" 4.2.3.) Główny kod CPV: 45231300-8");
  expect(work(location)).toMatchObject({location_review_status:"located",work_location:"Łekno"});
  expect(work(location.replace("Wągrowiecki","Pilski")).latitude).toBeUndefined();
  expect(work("Gmina Wągrowiec Powiat Wągrowiecki Województwo Wielkopolskie").latitude).toBeUndefined();
  expect(work("Gmina Wągrowiec Powiat Wągrowiecki Województwo Wielkopolskie miejscowość - Łekno i Pawłowo").latitude).toBeUndefined();
 });
});
