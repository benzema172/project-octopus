import {readFileSync} from "node:fs";
import {expect,it} from "vitest";
import {geminiQuotaError,geminiRateLimitInfo,dailyGeminiQuotaDelay} from "../lib/ai/gemini-rate-limit";
const now=Date.parse("2026-12-24T06:00:00Z");
it("keeps longer RetryInfo or Retry-After without revealing provider body",async()=>{
 const e=await geminiQuotaError(Response.json({private:"PRIVATE",error:{details:[{retryDelay:"900s"}]}},{status:429,headers:{"Retry-After":"120"}}),"Analysis",now);
 expect(e.message).not.toContain("PRIVATE");
 expect(geminiRateLimitInfo(e,now)).toMatchObject({retryAfterMs:900000,retryAt:"2026-12-24T06:15:00.000Z"});
 const header=await geminiQuotaError(new Response("",{status:429,headers:{"Retry-After":"Thu, 24 Dec 2026 07:00:00 GMT"}}),"Analysis",now);
 expect(geminiRateLimitInfo(header,now)?.retryAfterMs).toBe(3600000);
});
it("uses conservative fallback on missing or malformed delay instead of rapid retry",async()=>{
 const e=await geminiQuotaError(new Response("opaque",{status:429,headers:{"Retry-After":"bad"}}),"Analysis",now);
 expect(geminiRateLimitInfo(e,now)?.retryAfterMs).toBe(60000);
});
it("does not auto-run provider-consuming tests on main pushes and runs independent security first",()=>{
 const workflow=readFileSync(".github/workflows/e2e-staging.yml","utf8");
 expect(workflow).toContain("default: false");expect(workflow.match(/if: github.event_name == 'workflow_dispatch' && inputs.run_provider_audit/g)).toHaveLength(2);
 expect(workflow.indexOf("e2e-live-security.mjs")).toBeLessThan(workflow.indexOf("e2e-live-audit.mjs"));expect(workflow).toContain("Provider-dependent E2E not run");
 const doc=readFileSync("lib/ai/gemini-document.ts","utf8");expect(doc).toContain("new Set([408, 500, 502, 503, 504])");expect(doc.match(/status===429\)throw await geminiQuotaError/g)).toHaveLength(4);
});

it("explicit daily quota waits past midnight Pacific, including DST, not generic 429",async()=>{
 const payload={error:{details:[{"@type":"type.googleapis.com/google.rpc.QuotaFailure",violations:[{quotaId:"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]},{retryDelay:"60s"}]}};
 const localNow=Date.parse("2026-12-24T06:00:00Z");
 const e=await geminiQuotaError(Response.json(payload,{status:429}),"Analysis",localNow);
 expect(geminiRateLimitInfo(e,localNow)?.retryAt).toBe("2026-12-24T08:02:00.000Z");
 const summer=Date.parse("2026-07-07T04:00:00Z");
 expect(summer+dailyGeminiQuotaDelay(JSON.stringify(payload),summer)).toBe(Date.parse("2026-07-07T07:02:00Z"));
 expect(dailyGeminiQuotaDelay(JSON.stringify({error:{message:"per day"}}),summer)).toBe(0);
});

import {vi} from "vitest";
vi.mock("server-only",()=>({}));
vi.mock("@/lib/env",()=>({getOptionalEnv:()=>undefined,requireServerEnv:()=>"fixture-key"}));
vi.mock("@/lib/documents/field-evidence",()=>import("../lib/documents/field-evidence"));
vi.mock("@/lib/documents/classification",()=>import("../lib/documents/classification"));
it("document analysis actually returns sanitized 429 after one mocked provider request",async()=>{
 const {analyzeDocumentWithGemini}=await import("../lib/ai/gemini-document");
 const fetchMock=vi.fn(async()=>new Response(JSON.stringify({error:{details:[{retryDelay:"900s"}],message:"PRIVATE_PAYLOAD"}}),{status:429,headers:{"retry-after":"120"}}));
 vi.stubGlobal("fetch",fetchMock);
 try{await expect(analyzeDocumentWithGemini({fileName:"fixture.txt",mimeType:"text/plain",extractedText:"Synthetic text"})).rejects.toThrow("HTTP 429 retryDelay: 900s");expect(fetchMock).toHaveBeenCalledTimes(1);}finally{vi.unstubAllGlobals();}
});
