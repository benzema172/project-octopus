import {beforeEach,afterEach,expect,it,vi} from "vitest";
import {GET,POST,DELETE} from "../app/api/company/tenders/free-ai/key/route";
import {openRouterSecret,openRouterStatus,verifyOpenRouterKey} from "../lib/tenders/openrouter-vault";
import {readFileSync} from "node:fs";
const auth=vi.hoisted(()=>({user:vi.fn(),role:vi.fn(),access:vi.fn(),rpc:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/auth",()=>({getRequestUser:auth.user}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:auth.access}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:auth.role}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({rpc:auth.rpc})}));
vi.mock("@/lib/tenders/free-ai",()=>import("../lib/tenders/free-ai"));
vi.mock("@/lib/tenders/openrouter-vault",()=>import("../lib/tenders/openrouter-vault"));
const a="00000000-0000-4000-8000-000000000001",b="00000000-0000-4000-8000-000000000002";
const path="https://test/api/company/tenders/free-ai/key?workspaceId="+a;
const key="sk-or-v1-"+"a".repeat(64),other="sk-or-v1-"+"b".repeat(64);
const fixture={data:{is_free_tier:true,is_management_key:false,is_provisioning_key:false,byok_usage:0,free_model_daily_requests:{limit:50,remaining:38,used:12},label:"secret-label",creator_user_id:"private-id",raw:key}};
const response=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status});
const request=(method:string,body:unknown,origin="https://test")=>new Request(path,{method,headers:{"Content-Type":"application/json",Origin:origin},body:JSON.stringify(body)});
const fetcher=vi.fn();
beforeEach(()=>{
 vi.resetAllMocks();vi.stubGlobal("fetch",fetcher);vi.stubEnv("TENDERLOOP_FREE_AI_ENABLED","false");
 auth.user.mockResolvedValue({id:"actor"});auth.role.mockResolvedValue("admin");auth.access.mockResolvedValue(true);
 auth.rpc.mockResolvedValue({data:{recorded:false,configured:false,secret:null},error:null});
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("rejects foreign origin, no session and nonadmin before any RPC or provider",async()=>{
 expect((await POST(request("POST",{action:"verify"},"https://evil"))).status).toBe(403);
 auth.user.mockResolvedValueOnce(null);expect((await GET(new Request(path))).status).toBe(401);
 auth.role.mockResolvedValueOnce(null);expect((await DELETE(request("DELETE",{confirm:true}))).status).toBe(403);
 auth.access.mockResolvedValueOnce(false);expect((await POST(request("POST",{action:"verify"}))).status).toBe(403);
 expect(auth.rpc).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
});
it("connects only explicit own free account, read-only metadata, no key echo",async()=>{
 expect((await POST(request("POST",{action:"connect",key,dedicatedFreeAccount:false}))).status).toBe(400);
 expect(fetcher).not.toHaveBeenCalled();
 fetcher.mockResolvedValueOnce(response(fixture));
 auth.rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:{recorded:true,configured:true,updated_at:"2026-12-23T12:00:00Z",secret:key},error:null});
 const res=await POST(request("POST",{action:"connect",key,dedicatedFreeAccount:true}));expect(res.status).toBe(200);
 const result=await res.text();expect(result).toContain('"dailyRemaining":38');expect(result).not.toContain(key);expect(result).not.toContain("private-id");expect(result).not.toContain("secret-label");
 expect(fetcher).toHaveBeenCalledTimes(1);const [url,opts]=fetcher.mock.calls[0];expect(url).toBe("https://openrouter.ai/api/v1/key");expect(opts.method).toBe("GET");expect(opts.body).toBeUndefined();
 expect(auth.rpc).toHaveBeenCalledWith("tender_free_openrouter_set",{p_workspace_id:a,p_secret:key});
});
it("rotates only after successful metadata verification; no mutation on paid, BYOK or management token",async()=>{
 for(const data of [{...fixture.data,is_free_tier:false},{...fixture.data,byok_usage:1},{...fixture.data,is_management_key:true}]){
  fetcher.mockResolvedValueOnce(response({data}));expect((await POST(request("POST",{action:"connect",key:other,dedicatedFreeAccount:true}))).status).toBe(422);
 }
 expect(auth.rpc).not.toHaveBeenCalled();
 fetcher.mockResolvedValueOnce(response(fixture));auth.rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:{recorded:true,configured:true},error:null});
 expect((await POST(request("POST",{action:"connect",key:other,dedicatedFreeAccount:true}))).status).toBe(200);expect(auth.rpc).toHaveBeenCalledWith("tender_free_openrouter_set",{p_workspace_id:a,p_secret:other});
});
it("status never decrypts, verification scoped and errors redact provider supplied secret",async()=>{
 auth.rpc.mockResolvedValueOnce({data:{recorded:true,configured:true,secret:key},error:null});const res=await GET(new Request(path));expect(await res.text()).not.toContain(key);
 expect(auth.rpc).toHaveBeenLastCalledWith("tender_free_openrouter_status",{p_workspace_id:a});
 auth.rpc.mockResolvedValueOnce({data:{recorded:true,configured:true,secret:key},error:null});fetcher.mockResolvedValueOnce(response({error:{message:key}},401));
 const verify=await POST(request("POST",{action:"verify"}));expect(verify.status).toBe(422);expect(await verify.text()).not.toContain(key);
 expect(auth.rpc).toHaveBeenLastCalledWith("tender_free_openrouter_secret",{p_workspace_id:a});
});
it("tenant-isolated secret and explicit env scope; tombstone and vault failure never fallback",async()=>{
 vi.stubEnv("TENDERLOOP_FREE_AI_ENABLED","true");vi.stubEnv("TENDERLOOP_OPENROUTER_FREE_KEY",key);vi.stubEnv("TENDERLOOP_OPENROUTER_FREE_WORKSPACE_ID",a);
 expect(await openRouterSecret(b)).toBeNull();expect(await openRouterSecret(a)).toBe(key);
 auth.rpc.mockResolvedValueOnce({data:{recorded:true,configured:true,secret:other},error:null});expect(await openRouterSecret(b)).toBe(other);
 auth.rpc.mockResolvedValueOnce({data:{recorded:true,configured:false,secret:null},error:null});expect(await openRouterSecret(a)).toBeNull();
 auth.rpc.mockResolvedValueOnce({data:null,error:{message:key}});await expect(openRouterSecret(a)).rejects.toThrow("skarbca");
 auth.rpc.mockResolvedValueOnce({data:{recorded:true,configured:false},error:null});expect(await openRouterStatus(a)).toMatchObject({configured:false,source:"none"});
 expect(auth.rpc).toHaveBeenCalledWith("tender_free_openrouter_secret",{p_workspace_id:b});
});
it("disconnects only explicit workspace confirmation, no provider call",async()=>{
 expect((await DELETE(request("DELETE",{confirm:false}))).status).toBe(400);
 auth.rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:{recorded:true,configured:false},error:null});
 expect(await (await DELETE(request("DELETE",{confirm:true}))).json()).toMatchObject({ok:true,status:{configured:false}});
 expect(auth.rpc).toHaveBeenCalledWith("tender_free_openrouter_disconnect",{p_workspace_id:a});expect(fetcher).not.toHaveBeenCalled();
});
it("bounds input and metadata; migration guards",async()=>{
 expect((await POST(request("POST",{action:"connect",key:"x".repeat(5000),dedicatedFreeAccount:true}))).status).toBe(413);
 await expect(verifyOpenRouterKey(key,vi.fn().mockResolvedValue(response({data:"x".repeat(70000)})))).rejects.toThrow("limit");
 const sql=readFileSync("supabase/migrations/20261223152000_tender_free_openrouter_vault.sql","utf8");
 expect(sql).toContain("enable row level security");expect(sql).toContain("from public,anon,authenticated");expect(sql).toContain("to service_role");expect(sql).toContain("vault.decrypted_secrets");expect(sql).toContain("c.workspace_id=p_workspace_id");expect(sql).toContain("for update");
});
