import {beforeEach,afterEach,expect,it,vi} from "vitest";
import {GET,POST} from "../app/api/company/tenders/free-ai/route";
const auth=vi.hoisted(()=>({user:vi.fn(),role:vi.fn(),access:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:auth.user}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:auth.access}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:auth.role}));
vi.mock("@/lib/tenders/free-ai",()=>import("../lib/tenders/free-ai"));
vi.mock("@/lib/tenders/gemini-free",()=>import("../lib/tenders/gemini-free"));
vi.mock("@/lib/tenders/openrouter-vault",()=>import("../lib/tenders/openrouter-vault"));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({rpc:auth.rpc})}));
const workspace="00000000-0000-4000-8000-000000000001";
const path="https://test/api/company/tenders/free-ai?workspaceId="+workspace;
const model={id:"a/b:free",name:"B",context_length:12000,pricing:{prompt:"0",completion:"0"},architecture:{input_modalities:["text"],output_modalities:["text"]}};
const input={publicOnly:true,model:model.id,task:"search",fragment:"Przebudowa ulicy i kanalizacji"};
const post=(body:unknown)=>new Request(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
const fetcher=vi.fn();
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv("TENDERLOOP_FREE_AI_ENABLED","true");vi.stubEnv("TENDERLOOP_OPENROUTER_FREE_KEY","sk-or-v1-"+ "a".repeat(64));vi.stubEnv("TENDERLOOP_OPENROUTER_FREE_WORKSPACE_ID",workspace);auth.rpc.mockResolvedValue({data:{recorded:false,configured:false,secret:null},error:null});
 vi.stubGlobal("fetch",fetcher);auth.user.mockResolvedValue({id:"actor"});auth.role.mockResolvedValue("admin");auth.access.mockResolvedValue(true);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("denies unauthenticated and nonadmin before any provider call",async()=>{
 auth.user.mockResolvedValueOnce(null);expect((await GET(new Request(path))).status).toBe(401);
 auth.role.mockResolvedValueOnce(null);expect((await POST(post(input))).status).toBe(403);
 auth.access.mockResolvedValueOnce(false);expect((await GET(new Request(path))).status).toBe(403);
 expect(fetcher).not.toHaveBeenCalled();expect(auth.access).toHaveBeenLastCalledWith({workspaceId:workspace,userId:"actor",domain:"investments",level:"admin"});
});
it("disabled default is no provider request",async()=>{
 vi.stubEnv("TENDERLOOP_FREE_AI_ENABLED","false");
 expect(await (await GET(new Request(path))).json()).toEqual({enabled:false,models:[]});expect((await POST(post(input))).status).toBe(503);expect(fetcher).not.toHaveBeenCalled();
});
it("allows explicit anonymous catalog preview while inference is disabled",async()=>{
 vi.stubEnv("TENDERLOOP_FREE_AI_ENABLED","false");
 fetcher.mockResolvedValueOnce(new Response(JSON.stringify({data:[model]})));
 const res=await GET(new Request(path+"&catalog=1"));expect(res.status).toBe(200);expect(await res.json()).toMatchObject({enabled:false,models:[{id:model.id}],checkedAt:expect.any(String)});
 expect(fetcher.mock.calls[0][1].headers).toBeUndefined();expect((await POST(post(input))).status).toBe(503);expect(fetcher).toHaveBeenCalledTimes(1);
});
it("denies cross-site invocation and extra body fields",async()=>{
 const req=new Request(path,{method:"POST",headers:{"Content-Type":"application/json","sec-fetch-site":"cross-site"},body:JSON.stringify(input)});
 expect((await POST(req)).status).toBe(403);expect((await POST(post({...input,internalDocumentId:"secret"}))).status).toBe(400);expect(fetcher).not.toHaveBeenCalled();
});
it("rejects unconfirmed text or paid model before provider",async()=>{
 expect((await POST(post({...input,publicOnly:false}))).status).toBe(400);
 expect((await POST(post({...input,model:"a/b"}))).status).toBe(400);
 expect(fetcher).not.toHaveBeenCalled();
});
it("manual authenticated complete roundtrip and cooldown",async()=>{
 fetcher.mockResolvedValueOnce(new Response(JSON.stringify({data:[model]}))).mockResolvedValueOnce(new Response(JSON.stringify({data:{is_free_tier:true,is_management_key:false,is_provisioning_key:false,byok_usage:0}}))).mockResolvedValueOnce(new Response(JSON.stringify({data:[model]}))).mockResolvedValueOnce(new Response(JSON.stringify({model:model.id,usage:{cost:0},choices:[{message:{content:"podpowiedź"}}]})));
 const catalog=await GET(new Request(path));expect(catalog.status).toBe(200);expect(await catalog.json()).toMatchObject({enabled:true,models:[{id:model.id}]});
 const result=await POST(post(input));expect(result.status).toBe(200);expect(await result.json()).toMatchObject({answer:"podpowiedź",costUsd:0});
 expect((await POST(post(input))).status).toBe(429);expect(fetcher).toHaveBeenCalledTimes(4);
});
it("Gemini remains independent of existing Gemini key or OpenRouter key and never calls provider when unconfigured",async()=>{
 vi.stubEnv("TENDERLOOP_GEMINI_FREE_ENABLED","false");
 vi.stubEnv("GEMINI_API_KEY","existing-app-key");
 expect(await (await GET(new Request(path+"&provider=gemini&catalog=1"))).json()).toEqual({enabled:false,models:[]});
 expect((await POST(new Request(path+"&provider=gemini",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...input,model:"gemini-3.5-flash-lite"})}))).status).toBe(503);
 expect(fetcher).not.toHaveBeenCalled();
});
it("fixed short output budget, 429 receipt unknown cost and no fallback",async()=>{
 const ws="00000000-0000-4000-8000-000000000022";
 vi.stubEnv("TENDERLOOP_OPENROUTER_FREE_WORKSPACE_ID",ws);
 fetcher.mockResolvedValueOnce(Response.json({data:{is_free_tier:true,is_management_key:false,is_provisioning_key:false,byok_usage:0}})).mockResolvedValueOnce(Response.json({data:[model]})).mockResolvedValueOnce(Response.json({}, {status:429}));
 const request=new Request("https://test/api/company/tenders/free-ai?workspaceId="+ws,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...input,budget:"short"})});
 const response=await POST(request);expect(response.status).toBe(429);const data=await response.json();expect(data.receipt).toMatchObject({status:"failed",reason:"quota",costUsd:null,pages:null,outputLimit:250,callLimit:3,calls:3,generationAttempts:1,usage:{input:null,output:null,total:null}});expect(fetcher).toHaveBeenCalledTimes(3);expect(JSON.parse(fetcher.mock.calls[2][1].body).max_tokens).toBe(250);expect(JSON.stringify(data.receipt)).not.toContain(input.fragment);
});
it("provider truncated success is a partial receipt with true usage and verified free cost",async()=>{
 const ws="00000000-0000-4000-8000-000000000023";
 vi.stubEnv("TENDERLOOP_OPENROUTER_FREE_WORKSPACE_ID",ws);
 fetcher.mockResolvedValueOnce(Response.json({data:{is_free_tier:true,is_management_key:false,is_provisioning_key:false,byok_usage:0}})).mockResolvedValueOnce(Response.json({data:[model]})).mockResolvedValueOnce(Response.json({model:model.id,usage:{cost:0,prompt_tokens:75,completion_tokens:250,total_tokens:325},choices:[{finish_reason:"length",message:{content:"podpowiedź niepełna"}}]}));
 const response=await POST(new Request("https://test/api/company/tenders/free-ai?workspaceId="+ws,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...input,budget:"short"})}));
 expect(response.status).toBe(200);expect(await response.json()).toMatchObject({answer:"podpowiedź niepełna",receipt:{status:"partial",reason:"truncated",costUsd:0,costEvidence:"provider-zero",usage:{input:75,output:250,total:325}}});expect(fetcher).toHaveBeenCalledTimes(3);
});
