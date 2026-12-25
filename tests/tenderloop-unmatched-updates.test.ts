import {describe,it,expect} from "vitest";
import {captureUnmatchedUpdate,unmatchedLedger,readUnmatchedRuns,unmatchedReason,UNMATCHED_UPDATE_LIMIT} from "../lib/tenders/unmatched-updates";
const n={source:"bzp",external_id:"2026/BZP 00611217/01",prior_external_id:"2026/BZP 00582494/01",reference:"ocds-148610-281d4877-5efb-4426-9478-aa9b68e03498",published_at:"2026-12-21T09:00:00+01:00",source_url:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/08df5d0d-e69f-3ea6-2a2b-3b0001daa0a1"};
const r=captureUnmatchedUpdate(n,"not_found")!;
const run={id:"run",status:"partial",finished_at:"2026-12-24T19:00:14.184Z"};
describe("unmatched update observations",()=>{
 it("preserves exact source identifiers and source publication date without inferring original",()=>{
  expect(r).toEqual({source:"bzp",number:n.external_id,prior:n.prior_external_id,reference:n.reference,publishedAt:"2026-12-21T08:00:00.000Z",sourceUrl:n.source_url,reason:"not_found"});
  expect(captureUnmatchedUpdate({...n,source:"ted",external_id:"894683-2026",prior_external_id:"893373-2026",reference:"bf74fb1b-b9d6-4986-b927-c070829cff32"},"conflicting_link")).toMatchObject({source:"ted",number:"894683-2026",prior:"893373-2026",sourceUrl:"https://ted.europa.eu/pl/notice/-/detail/894683-2026"});
 });
 it("rejects malformed or unsupported IDs, never preserves external URL or guesses missing values",()=>{
  expect(captureUnmatchedUpdate({...n,external_id:"title"},"not_found")).toBeNull();
  expect(captureUnmatchedUpdate({...n,source:"other"},"not_found")).toBeNull();
  expect(captureUnmatchedUpdate({...n,prior_external_id:n.external_id,reference:"untrusted text",published_at:"2026-12-21",source_url:"https://evil.test/"}, "missing_link")).toMatchObject({prior:null,reference:null,publishedAt:null,sourceUrl:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2026%2FBZP%2000611217%2F01"});
 });
 it("distinguishes conflicting, invalid, ambiguous and missing links",()=>{
  const flags={conflict:false,ambiguous:false,hasLink:false};
  expect(unmatchedReason(flags)).toBe("missing_link");
  expect(unmatchedReason({...flags,hasLink:true})).toBe("not_found");
  expect(unmatchedReason({...flags,ambiguous:true})).toBe("ambiguous_reference");
  expect(unmatchedReason({...flags,conflict:true})).toBe("conflicting_link");
  expect(unmatchedReason({...flags,conflict:true,invalidDeadline:true})).toBe("invalid_deadline");
 });
 it("caps capture and reports omissions; dedup source and exact number",()=>{
  const records=Array.from({length:105},(_,i)=>({...r,number:`2026/BZP ${String(i+1).padStart(8,"0")}/01`}));
  expect(unmatchedLedger(107,[...records,records[0]])).toMatchObject({total:107,omitted:7,items:expect.any(Array)});
  expect(unmatchedLedger(107,records).items).toHaveLength(UNMATCHED_UPDATE_LIMIT);
  expect(unmatchedLedger(2,[r,r])).toMatchObject({total:2,omitted:1,items:[r]});
 });
 it("historical aggregate stays unknown; rejects inconsistent or malformed snapshots",()=>{
  expect(readUnmatchedRuns([{...run,summary:{unmatchedUpdates:42}}])).toEqual([{id:"run",at:"2026-12-24T19:00:14.184Z",total:42,ledger:null}]);
  const ledger=unmatchedLedger(2,[r]);
  expect(readUnmatchedRuns([{...run,summary:{unmatchedUpdates:2,unmatchedUpdateLedger:ledger}}])[0].ledger).toEqual(ledger);
  expect(readUnmatchedRuns([{...run,summary:{unmatchedUpdates:3,unmatchedUpdateLedger:ledger}}])[0].ledger).toBeNull();
  expect(readUnmatchedRuns([{...run,summary:{unmatchedUpdates:2,unmatchedUpdateLedger:{...ledger,items:[{...r,reason:"__proto__"}]}}}])[0].ledger).toBeNull();
  expect(readUnmatchedRuns([{...run,status:"running",summary:{unmatchedUpdates:2}}])).toEqual([]);
 });
});
