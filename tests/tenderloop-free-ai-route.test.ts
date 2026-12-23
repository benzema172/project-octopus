import {beforeEach,afterEach,expect,it,vi} from "vitest";
import {GET,POST} from "../app/api/company/tenders/free-ai/route";
const auth=vi.hoisted(()=>({user:vi.fn(),role:vi.fn(),access:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:auth.user}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:auth.access}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:auth.role}));
vi.mock("@/lib/tenders/free-ai",()=>import("../lib/tenders/free-ai"));
const workspace="00000000-0000-4000-8000-000000000001";
const path="https://test/api/company/tenders/free-ai?workspaceId="+workspace;
const model={id:"a/b:free",name:"B",context_length:12000,pricing:{prompt:"0",completion:"0"},architecture:{input_modalities:["text"],output_modalities:["text"]}};
const input={publicOnly:true,model:model.id,task:"search",fragment:"Przebudowa ulicy i kanalizacji"};
const post=(body:unknown)=>new Request(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
const fetcher=vi.fn();
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv("TENDERLOOP_FREE_AI_ENABLED","true");vi.stubEnv("TENDERLOOP_OPENROUTER_FREE_KEY","test-key");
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
 fetcher.mockResolvedValueOnce(new Response(JSON.stringify({data:[model]}))).mockResolvedValueOnce(new Response(JSON.stringify({data:[model]}))).mockResolvedValueOnce(new Response(JSON.stringify({model:model.id,usage:{cost:0},choices:[{message:{content:"podpowiedź"}}]})));
 const catalog=await GET(new Request(path));expect(catalog.status).toBe(200);expect(await catalog.json()).toMatchObject({enabled:true,models:[{id:model.id}]});
 const result=await POST(post(input));expect(result.status).toBe(200);expect(await result.json()).toMatchObject({answer:"podpowiedź",costUsd:0});
 expect((await POST(post(input))).status).toBe(429);expect(fetcher).toHaveBeenCalledTimes(3);
});
