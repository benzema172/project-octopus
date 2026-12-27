import {beforeEach,afterEach,expect,it,vi} from "vitest";
import {localIntent,parseProviderConcepts,TRADE_CONCEPTS} from "../lib/tenders/intent-assistant";
const mocks=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),env:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/auth",()=>({getRequestUser:mocks.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mocks.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:mocks.access}));
vi.mock("../lib/env",()=>({getOptionalEnv:mocks.env}));
vi.mock("@/lib/tenders/intent-assistant",()=>import("../lib/tenders/intent-assistant"));
vi.mock("@/lib/tenders/intent-assistant-provider",()=>import("../lib/tenders/intent-assistant-provider"));
import {POST} from "../app/api/company/tenders/intent-assistant/route";
const workspaceId="00000000-0000-4000-8000-000000000001";
const req=(data:Record<string,unknown>={})=>new Request("https://test.local/api/company/tenders/intent-assistant",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,query:"modernizacja wodociągu i wentylacji",consent:true,...data})});
beforeEach(()=>{vi.resetAllMocks();mocks.user.mockResolvedValue({id:"actor"});mocks.member.mockResolvedValue("member");mocks.access.mockResolvedValue(true);mocks.env.mockImplementation((key:string)=>({"TENDER_INTENT_GEMINI_ENABLED":"true","GEMINI_API_KEY":"test","AI_PROVIDER":"gemini"} as Record<string,string>)[key]);});
afterEach(()=>vi.unstubAllGlobals());
it("recognizes independent Polish trades; excludes misleading negation and cable sewer",()=>{expect(localIntent("budowa wodociągu i wentylacji").concepts).toEqual(["water","hvac"]);expect(localIntent("kanalizacja kablowa").concepts).toEqual(["fiber"]);expect(localIntent("wentylacja bez elektryki")).toEqual({concepts:[],uncertain:true});expect(localIntent("Wągrowiec 40 km").concepts).toEqual([]);expect(TRADE_CONCEPTS.water).toBe("wodociag");});
it("strictly validates allowed concepts and rejects arbitrary data",()=>{expect(parseProviderConcepts({concepts:["water","water","road"]})).toEqual(["water","road"]);expect(parseProviderConcepts({concepts:["malicious"]})).toBeNull();expect(parseProviderConcepts({concepts:["water"],url:"https://bad"})).toBeNull();});
it("requires authorization and explicit consent; default off sends nothing",async()=>{const f=vi.fn();vi.stubGlobal("fetch",f);mocks.user.mockResolvedValueOnce(null);expect((await POST(req())).status).toBe(401);mocks.access.mockResolvedValueOnce(false);expect((await POST(req())).status).toBe(403);expect((await POST(req({consent:false}))).status).toBe(400);mocks.env.mockReturnValue(undefined);const r=await (await POST(req())).json();expect(r).toEqual({concepts:["water","hvac"],mode:"local",uncertain:false});expect(f).not.toHaveBeenCalled();});
it("provider sends query only (not workspace, records or arbitrary URLs) and accepts bounded concepts",async()=>{const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:'{"concepts":["heat"]}'}]}}]})));vi.stubGlobal("fetch",f);expect(await (await POST(req())).json()).toMatchObject({concepts:["heat"],mode:"ai",uncertain:false,receipt:{status:"complete",costUsd:null,generationAttempts:1,outputLimit:128}});expect(f).toHaveBeenCalledTimes(1);const [url,opts]=f.mock.calls[0];expect(url).toMatch(/^https:\/\/generativelanguage.googleapis.com\//);expect(opts.redirect).toBe("error");expect(opts.body).not.toContain(workspaceId);expect(JSON.parse(opts.body).contents[0].parts[0].text).toBe(JSON.stringify({query:"modernizacja wodociągu i wentylacji"}));});
it("invalid provider output falls back; negatives never sent",async()=>{const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:'{"concepts":["https://bad"]}'}]}}]})));vi.stubGlobal("fetch",f);expect((await (await POST(req())).json()).mode).toBe("local");expect((await (await POST(req({query:"wentylacja bez elektryki"}))).json()).uncertain).toBe(true);expect(f).toHaveBeenCalledTimes(1);});

it("partial provider concepts never replace the deterministic independent trade matches",async()=>{
 const f=vi.fn().mockResolvedValue(Response.json({candidates:[{finishReason:"MAX_TOKENS",content:{parts:[{text:'{"concepts":["heat"]}'}]}}]}));vi.stubGlobal("fetch",f);
 expect(await (await POST(req())).json()).toMatchObject({concepts:["water","hvac"],mode:"local",receipt:{status:"partial",reason:"truncated",calls:1}});
 expect(f).toHaveBeenCalledOnce();
});
