import {describe,it,expect,vi} from "vitest";
import {workspaceCloudflareFreeConfig,cloudflareFreeCatalog,runCloudflareFree} from "../lib/tenders/cloudflare-free";
import {parseFreeAiInput,isCloudflareFreeModel,CLOUDFLARE_FREE_MODELS} from "../lib/tenders/free-ai";
import {inferenceGuard} from "../lib/tenders/inference-budget";
const workspace="00000000-0000-4000-8000-000000000221";
const env={TENDERLOOP_CLOUDFLARE_ENABLED:"true",TENDERLOOP_CLOUDFLARE_WORKSPACE_ID:workspace,TENDERLOOP_CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),TENDERLOOP_CLOUDFLARE_AI_TOKEN:"a".repeat(40),TENDERLOOP_CLOUDFLARE_BILLING_TOKEN:"b".repeat(40)};
const config=workspaceCloudflareFreeConfig(workspace,env)!;
const model=CLOUDFLARE_FREE_MODELS[0].id;
const fragment="Remont korytarza i instalacji oświetlenia.";
const input=parseFreeAiInput({model,task:"scope",fragment,publicOnly:true,budget:"short"},isCloudflareFreeModel);
const envelope=(rows:unknown[],result_info?:unknown)=>Response.json({success:true,errors:[],result:rows,...(result_info?{result_info}:{})});
const models=()=>envelope(CLOUDFLARE_FREE_MODELS.map(m=>({name:m.id})));
const empty=()=>envelope([],{page:1,count:0,total_count:0});
const ok=()=>Response.json({model,usage:{prompt_tokens:120,completion_tokens:10,total_tokens:130},choices:[{finish_reason:"stop",message:{content:"Budowlana; elektryczna"}}]});
describe("Cloudflare Free fail-closed account boundary",()=>{
 it("requires dedicated separate credentials, exact workspace and explicit enable",()=>{
  expect(config).not.toBeNull();expect(workspaceCloudflareFreeConfig("wrong",env)).toBeNull();
  expect(workspaceCloudflareFreeConfig(workspace,{...env,TENDERLOOP_CLOUDFLARE_ENABLED:"false"})).toBeNull();
  expect(workspaceCloudflareFreeConfig(workspace,{...env,TENDERLOOP_CLOUDFLARE_BILLING_TOKEN:env.TENDERLOOP_CLOUDFLARE_AI_TOKEN})).toBeNull();
 });
 it("requires verified empty billing and lists only exact reviewed catalog models",async()=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(envelope([{name:model},{name:"@cf/moonshotai/kimi-k2.6"}]));
  expect(await cloudflareFreeCatalog(config,fetcher)).toMatchObject([{id:model}]);expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls.every(([,init])=>init?.method==="GET")).toBe(true);
 });
 it.each([["paid",()=>envelope([{rate_plan:{id:"WORKERS_PAID"},price:5}])],["unknown",()=>envelope([{price:0}])],["partial",()=>envelope([],{page:1,count:0,total_count:1})],["card",()=>empty()] ] as const)("blocks %s before generation",async(kind,subs)=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(models()).mockResolvedValueOnce(subs()).mockResolvedValueOnce(kind==="card"?envelope([{id:"sensitive-payment-marker"}]):empty());
  await expect(runCloudflareFree(input,config,fetcher)).rejects.toThrow("Nie potwierdzono");
  expect(fetcher.mock.calls.every(([,init])=>init?.method!=="POST")).toBe(true);
 });
 it("does not accept API failure or malformed subscription response",async()=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(models()).mockResolvedValueOnce(Response.json({success:false,result:[],errors:[]}));
  await expect(runCloudflareFree(input,config,fetcher)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(2);
 });
 it("does not send a paid-only or no longer catalogued model",async()=>{
  const fetcher=vi.fn<typeof fetch>();
  await expect(runCloudflareFree({...input,model:"@cf/moonshotai/kimi-k2.6"},config,fetcher)).rejects.toThrow();expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(envelope([]));
  await expect(runCloudflareFree(input,config,fetcher)).rejects.toThrow();expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it("runs a single explicitly scoped model after the billing checks; true usage and no payment data",async()=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(models()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(ok());
  const guard=inferenceGuard(30_000,4,undefined,Date.now(),fetcher);
  expect(await runCloudflareFree(input,config,guard.fetch)).toMatchObject({answer:"Budowlana; elektryczna",costUsd:0,costEvidence:"cloudflare-free-account",usage:{input:120,output:10,total:130}});
  const body=JSON.parse(String(fetcher.mock.calls[3][1]?.body));expect(body).toMatchObject({model,max_tokens:250,stream:false,options:{rejectIfBusy:true}});expect(body.messages[1].content).toBe(fragment);expect(body.tools).toBeUndefined();expect(body.gateway).toBeUndefined();
  expect(guard.stats()).toMatchObject({calls:4,generationAttempts:1});
  expect(fetcher.mock.calls[1][1]?.headers).toEqual({Authorization:"Bearer "+config.billingToken});
  expect(fetcher.mock.calls[3][1]?.headers).toMatchObject({Authorization:"Bearer "+config.aiToken});
 });
 it("rejects mismatch and quota without fallback or retry",async()=>{
  for(const response of [Response.json({}, {status:429}),Response.json({model:"unexpected",choices:[{finish_reason:"stop",message:{content:"wrong"}}]})]){
   const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(models()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(response);
   await expect(runCloudflareFree(input,config,fetcher)).rejects.toThrow();expect(fetcher).toHaveBeenCalledTimes(4);
  }
 });
});
it("accepts documented optional pagination fields only for a complete empty first page",async()=>{
 const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(envelope([],{page:1,count:0,per_page:50})).mockResolvedValueOnce(envelope([],{count:0})).mockResolvedValueOnce(models());
 expect(await cloudflareFreeCatalog(config,fetcher)).toHaveLength(CLOUDFLARE_FREE_MODELS.length);
});
it("sanitizes billing diagnostics and provides actual safe reason without inference",async()=>{
 const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(models()).mockResolvedValueOnce(envelope([{id:"sensitive-subscription-id",rate_plan:{id:"WORKERS_PAID",public_name:"sensitive"},price:5,address:"sensitive"}]));
 await expect(runCloudflareFree(input,config,fetcher)).rejects.toThrow("subskrypcje: 1 pozycji; WORKERS_PAID / cena dodatnia");
 expect(fetcher).toHaveBeenCalledTimes(2);
 const second=vi.fn<typeof fetch>().mockResolvedValueOnce(models()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(envelope([{id:"private-card-id"}]));
 try{await runCloudflareFree(input,config,second);throw Error("unexpected")}catch(e){expect(String(e)).toContain("wykryto metodę płatności");expect(String(e)).not.toContain("private-card-id")}
 expect(second).toHaveBeenCalledTimes(3);
});
