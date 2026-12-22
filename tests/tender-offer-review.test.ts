import { describe,it,expect } from "vitest";
import { offerChecks,parseOfferReview,deadlineInfo } from "../lib/tenders/offer-review";
const review=Object.fromEntries(Object.keys(offerChecks).map(key=>[key,{decision:"checked",note:"Dokument potwierdzony"}]));
describe("offer review",()=>{
  it("requires evidence for every check, allows documented non-applicable security only",()=>{
    expect(parseOfferReview(review)).toEqual(review);
    expect(parseOfferReview({...review,price:{decision:"checked",note:" "}})).toBeNull();
    expect(parseOfferReview({...review,price:{decision:"not_applicable",note:"Nie dotyczy"}})).toBeNull();
    expect(parseOfferReview({...review,security:{decision:"not_applicable",note:"SWZ nie wymaga"}})).not.toBeNull();
  });
  it("does not invent deadlines",()=>{
    expect(deadlineInfo(null,0).state).toBe("unknown");
    expect(deadlineInfo("1970-01-01T00:00:00Z",0).state).toBe("past");
    expect(deadlineInfo("1970-01-01T12:00:00Z",0).state).toBe("urgent");
    expect(deadlineInfo("1970-01-10T00:00:00Z",0).state).toBe("future");
  });
});
