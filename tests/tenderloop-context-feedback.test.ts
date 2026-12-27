import {describe,it,expect} from "vitest";
import {tenderFeedbackContext} from "../lib/tenders/context-feedback";
describe("operation feedback context",()=>{
 it("describes the actual action and originating tender, rather than a later page",()=>{
  expect(tenderFeedbackContext("update"," Wysoka - boisko ")).toBe("Decyzja lub edycja karty · Wysoka - boisko");
  expect(tenderFeedbackContext("resolveClarification","Łekno")).toBe("Wpływ odpowiedzi · Łekno");
  expect(tenderFeedbackContext("scan")).toBe("Skaner przetargów");
 });
 it("uses a bounded neutral label for unknown action without invented status",()=>{
  expect(tenderFeedbackContext("unknown"," ")).toBe("Operacja w przetargach");
  expect(tenderFeedbackContext("unknown","x".repeat(900)).length).toBe("Operacja w przetargach · ".length+125);
 });
});
