import {test} from "vitest";
import assert from "node:assert/strict";
import {gzipSync} from "node:zlib";
import {Readable} from "node:stream";
import {parseNotice,inspectArchive,canonicalPublicationId} from "../scripts/tenders/ted-archive.mjs";
const scope={date:"2026-12-23",gazette:"249/2026",nuts:["PL418"]};
const expected={...scope,id:"123-2026"};
const xml=({id="00000123-2026",date="2026-12-23+01:00",issue="249/2026",nuts="PL418",change="",lots=[["2027-01-05+01:00","09:00:00+01:00"]]}={})=>Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><ContractNotice xmlns="urn:oasis:names:specification:ubl:schema:xsd:ContractNotice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:efac="http://data.europa.eu/p27/eforms-ubl-extension-aggregate-components/1" xmlns:efbc="http://data.europa.eu/p27/eforms-ubl-extension-basic-components/1" xmlns:efext="http://data.europa.eu/p27/eforms-ubl-extensions/1" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><efext:EformsExtension>${change?'<efac:Changes><efbc:ChangedNoticeIdentifier>'+change+'</efbc:ChangedNoticeIdentifier></efac:Changes>':''}
<efac:Publication><efbc:NoticePublicationID>${id}</efbc:NoticePublicationID><efbc:PublicationDate>${date}</efbc:PublicationDate><efbc:GazetteID>${issue}</efbc:GazetteID></efac:Publication>
<efac:Organizations><efac:Organization><efac:Company><cac:PartyIdentification><cbc:ID schemeName="organization">ORG-1</cbc:ID></cac:PartyIdentification><cac:PartyName><cbc:Name languageID="POL">Gmina</cbc:Name></cac:PartyName><cac:PostalAddress><cbc:CityName>Wągrowiec</cbc:CityName><cbc:CountrySubentityCode listName="nuts">PL418</cbc:CountrySubentityCode></cac:PostalAddress></efac:Company></efac:Organization></efac:Organizations></efext:EformsExtension></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
<cbc:ContractFolderID>bf74fb1b-b9d6-4986-b927-c070829cff32</cbc:ContractFolderID><cbc:NoticeTypeCode listName="competition">cn-standard</cbc:NoticeTypeCode>
<cac:ContractingParty><cac:Party><cac:PartyIdentification><cbc:ID schemeName="organization">ORG-1</cbc:ID></cac:PartyIdentification></cac:Party></cac:ContractingParty>
<cac:ProcurementProject><cbc:Name languageID="POL">Budowa sieci</cbc:Name><cac:RealizedLocation><cac:Address><cbc:CityName>Swarzędz</cbc:CityName><cbc:CountrySubentityCode listName="nuts">${nuts}</cbc:CountrySubentityCode></cac:Address></cac:RealizedLocation><cac:MainCommodityClassification><cbc:ItemClassificationCode listName="cpv">45231300</cbc:ItemClassificationCode></cac:MainCommodityClassification></cac:ProcurementProject>
${lots.map(([day,time])=>`<cac:ProcurementProjectLot><cac:TenderingProcess><cac:TenderSubmissionDeadlinePeriod><cbc:EndDate>${day}</cbc:EndDate><cbc:EndTime>${time}</cbc:EndTime></cac:TenderSubmissionDeadlinePeriod></cac:TenderingProcess></cac:ProcurementProjectLot>`).join("")}</ContractNotice>`);
function tar(name,body,type="0"){const h=Buffer.alloc(512);h.write(name);h.write("0000644\0",100);h.write("0000000\0",108);h.write("0000000\0",116);h.write(body.length.toString(8).padStart(11,"0")+"\0",124);h.write("00000000000\0",136);h.fill(32,148,156);h.write(type,156);h.write("ustar\0",257);const sum=h.reduce((a,b)=>a+b,0);h.write(sum.toString(8).padStart(6,"0")+"\0 ",148);return Buffer.concat([h,body,Buffer.alloc((512-body.length%512)%512)]);}
const archive=(...files)=>gzipSync(Buffer.concat([...files,Buffer.alloc(1024)]));
const stream=b=>Readable.from([b.subarray(0,7),b.subarray(7)]);
test("eForms fields match real performance, not buyer address",()=>{const r=parseNotice(xml(),expected);assert.equal(r.candidate.deadline,"2027-01-05T08:00:00.000Z");assert.equal(r.candidate.buyer,"Gmina");assert.deepEqual(r.candidate.cityProc,["Swarzędz"]);assert.equal(parseNotice(xml({nuts:"PL999"}),expected).candidate,null);});
test("change notice prior is exact canonical number, with independent procedure and publication",()=>{const c=parseNotice(xml({change:"00000456-2026"}),expected).candidate;assert.equal(c.form,"change");assert.equal(c.prior,"456-2026");assert.equal(c.id,"123-2026");assert.equal(c.printedId,"00000123-2026");assert.equal(canonicalPublicationId("0000-2026"),null);});
test("multiple different lot deadlines never collapse to a date",()=>{const a=parseNotice(xml({lots:[["2027-01-05","09:00:00+01:00"],["2027-01-06","09:00:00+01:00"]]}),expected).candidate;assert.equal(a.deadline,null);assert.equal(a.lotDeadlineConflict,true);});
test("reject date, issue, identity and DTD mismatch",()=>{for(const opts of [{date:"2026-12-22"},{issue:"248/2026"},{id:"00000124-2026"}])assert.throws(()=>parseNotice(xml(opts),expected),/identity/);const malicious=Buffer.from(xml().toString().replace("?><ContractNotice",'?><!DOCTYPE ContractNotice [<!ENTITY x SYSTEM "file:///etc/passwd">]><ContractNotice'));assert.throws(()=>parseNotice(malicious,expected),/DTD/);});
test("archive only accepts regular expected issue members; duplicates, traversal and truncation rejected",async()=>{const f=tar("20261223_249/00000123_2026.xml",xml());const ok=await inspectArchive(stream(archive(f)),scope);assert.equal(ok.validated,1);assert.equal(ok.candidates[0].id,"123-2026");await assert.rejects(inspectArchive(stream(archive(f,f)),scope),/unexpected/);await assert.rejects(inspectArchive(stream(archive(tar("../00000123_2026.xml",xml()))),scope),/unexpected/);await assert.rejects(inspectArchive(stream(archive(tar("20261223_249/00000123_2026.xml",xml(),"2"))),scope),/unexpected/);await assert.rejects(inspectArchive(stream(gzipSync(f)),scope),/incomplete/);});
test("ambiguous singleton and inconsistent date/time offsets fail closed",()=>{
 const duplicate=Buffer.from(xml().toString().replace("</efbc:NoticePublicationID>","</efbc:NoticePublicationID><efbc:NoticePublicationID>00000123-2026</efbc:NoticePublicationID>"));
 assert.throws(()=>parseNotice(duplicate,expected),/duplicate publication/);
 for(const lots of [[["2027-01-05+02:00","09:00:00+01:00"]],[["2027-01-05","09:00:00+15:00"]]]){
  assert.equal(parseNotice(xml({lots}),expected).candidate.deadline,null);
 }
});
test("reject trailing incomplete padding and nonmatching checksum",async()=>{
 const member=tar("20261223_249/00000123_2026.xml",xml());
 await assert.rejects(inspectArchive(stream(gzipSync(Buffer.concat([member,Buffer.alloc(1025)]))),scope),/incomplete/);
 member[0]^=1;await assert.rejects(inspectArchive(stream(archive(member)),scope),/checksum/);
});
test("offline command uses production mapping and never admits a change as new",async()=>{
 const {mkdtemp,writeFile,rm}=await import("node:fs/promises");
 const {tmpdir}=await import("node:os");const {join}=await import("node:path");
 const {execFileSync}=await import("node:child_process");
 const dir=await mkdtemp(join(tmpdir(),"ted-review-"));
 try{
  const path=join(dir,"issue.tar.gz");
  const body=Buffer.from(xml({change:"00000456-2026"}).toString().replace("<cac:ProcurementProjectLot>","<cac:ProcurementProjectLot><cac:ProcurementProject><cac:RealizedLocation><cac:Address><cbc:CityName>Swarzędz</cbc:CityName><cbc:CountrySubentityCode listName=\"nuts\">PL418</cbc:CountrySubentityCode></cac:Address></cac:RealizedLocation></cac:ProcurementProject>"));
  await writeFile(path,archive(tar("20261223_249/00000123_2026.xml",body)));
  const report=JSON.parse(execFileSync(process.execPath,["scripts/tender-ted-archive-review.mjs",path,scope.date,scope.gazette],{encoding:"utf8"}));
  assert.equal(report.mode,"read_only_manual_recovery");assert.equal(report.validated,1);
  assert.equal(report.archiveUrl,"https://ted.europa.eu/packages/daily/202600249");
  const c=report.candidates[0];assert.equal(c.disposition,"reconcile_change");assert.equal(c.areaClass,"inside");
  assert.equal(c.site.work_location,"Swarzędz");assert.deepEqual(c.matchedIndustries,["sanitary"]);
  assert.equal(c.priorUrl,"https://ted.europa.eu/en/notice/-/detail/456-2026");
 }finally{await rm(dir,{recursive:true,force:true});}
});
