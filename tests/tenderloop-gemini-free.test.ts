import {describe,it,expect,vi} from "vitest";
import {generateKeyPairSync} from "node:crypto";
import {geminiFreeConfig,workspaceGeminiFreeConfig,geminiFreeCatalog,runGeminiFree} from "../lib/tenders/gemini-free";
import {parseFreeAiInput,isGeminiFreeModel} from "../lib/tenders/free-ai";
const {privateKey}=generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
const env={TENDERLOOP_GEMINI_FREE_ENABLED:"true",TENDERLOOP_GEMINI_FREE_KEY:"fake-key-for-mocked-tests-only",TENDERLOOP_GEMINI_FREE_KEY_RESOURCE:"projects/123456789/locations/global/keys/abc-def",TENDERLOOP_GEMINI_VERIFY_SERVICE_ACCOUNT_JSON:JSON.stringify({type:"service_account",client_email:"verifier@tender-free.iam.gserviceaccount.com",private_key:privateKey})};
const config=geminiFreeConfig(env)!;
const model="gemini-3.5-flash-lite";
const input=parseFreeAiInput({model,task:"search",publicOnly:true,fragment:"Budowa nowej drogi publicznej."},isGeminiFreeModel);
const response=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status});
const billing={name:"projects/tender-free/billingInfo",projectId:"tender-free",billingEnabled:false,billingAccountName:""};
const modelData=(id:string)=>({name:"models/"+id,displayName:id,inputTokenLimit:100000,outputTokenLimit:1000,supportedGenerationMethods:["generateContent"]});
const fixtures=()=>vi.fn().mockResolvedValueOnce(response({access_token:"test-token",token_type:"Bearer"})).mockResolvedValueOnce(response({keyString:config.key})).mockResolvedValueOnce(response({name:"projects/123456789",projectId:"tender-free",state:"ACTIVE"}));
describe("Gemini dedicated no-billing gate",()=>{
 it("no reuse of shared provider key; fail closed on invalid config or consent",()=>{
  expect(geminiFreeConfig({GEMINI_API_KEY:"existing-key"})).toBeNull();
  expect(geminiFreeConfig({...env,TENDERLOOP_GEMINI_FREE_KEY_RESOURCE:"https://evil.example/keys/secret"})).toBeNull();
  expect(()=>parseFreeAiInput({model,task:"summary",publicOnly:false,fragment:"publiczny dokument"},isGeminiFreeModel)).toThrow();
  expect(()=>parseFreeAiInput({model:"gemini-4-carbon",task:"summary",publicOnly:true,fragment:"publiczny dokument"},isGeminiFreeModel)).toThrow();
 });
 it("only permits the exact explicitly configured workspace and fails closed before provider calls",()=>{
  const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002";
  expect(workspaceGeminiFreeConfig(a,env)).toBeNull();
  expect(workspaceGeminiFreeConfig(b,{...env,TENDERLOOP_GEMINI_FREE_WORKSPACE_ID:a})).toBeNull();
  expect(workspaceGeminiFreeConfig(a,{...env,TENDERLOOP_GEMINI_FREE_WORKSPACE_ID:a})).toEqual(config);
 });
 it("rejects verifier from another project before accessing billing or generating text",async()=>{
  const other=geminiFreeConfig({...env,TENDERLOOP_GEMINI_VERIFY_SERVICE_ACCOUNT_JSON:JSON.stringify({type:"service_account",client_email:"verifier@other-project.iam.gserviceaccount.com",private_key:privateKey})})!;
  const mock=fixtures();await expect(runGeminiFree(input,other,mock)).rejects.toThrow("Weryfikator Google nie należy");expect(mock).toHaveBeenCalledTimes(3);
 });
 it("blocks mismatched key before checking or sending inference",async()=>{
  const mock=vi.fn().mockResolvedValueOnce(response({access_token:"test-token",token_type:"Bearer"})).mockResolvedValueOnce(response({keyString:"wrong"}));
  await expect(runGeminiFree(input,config,mock)).rejects.toThrow("Klucz Gemini nie należy");
  expect(mock).toHaveBeenCalledTimes(2);
  expect(mock.mock.calls[1][0]).not.toContain(config.key);
 });
 it("blocks linked, paid, unknown, mismatched and unavailable billing proofs",async()=>{
  for(const x of [{...billing,billingEnabled:true},{...billing,billingEnabled:undefined},{...billing,billingAccountName:"billingAccounts/closed"},{...billing,projectId:"somewhere-else"}]){
   const mock=fixtures().mockResolvedValueOnce(response(x));
   await expect(runGeminiFree(input,config,mock)).rejects.toThrow("Nie potwierdzono wyłączonych rozliczeń");
   expect(mock).toHaveBeenCalledTimes(4);
  }
  const denied=fixtures().mockResolvedValueOnce(response({},403));
  await expect(runGeminiFree(input,config,denied)).rejects.toThrow();
  expect(denied).toHaveBeenCalledTimes(4);
 });
 it("cannot use stale proof if billing changes after model discovery",async()=>{
  const mock=fixtures().mockResolvedValueOnce(response(billing)).mockResolvedValueOnce(response(modelData(model))).mockResolvedValueOnce(response({...billing,billingEnabled:true}));
  await expect(runGeminiFree(input,config,mock)).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(6);
  expect(mock.mock.calls.some(c=>String(c[0]).includes(":generateContent"))).toBe(false);
 });
 it("verified public-only inference once, using dedicated key in header, no tools/fallback",async()=>{
  const mock=fixtures().mockResolvedValueOnce(response(billing)).mockResolvedValueOnce(response(modelData(model))).mockResolvedValueOnce(response(billing)).mockResolvedValueOnce(response({modelVersion:model,candidates:[{finishReason:"STOP",content:{parts:[{thought:true,text:"internal"},{text:"FRAZA: remont drogi"}]}}]}));
  const result=await runGeminiFree(input,config,mock);
  expect(result).toMatchObject({answer:"FRAZA: remont drogi",costUsd:0,costEvidence:"billing-disabled-project"});
  expect(mock).toHaveBeenCalledTimes(7);
  const [url,opts]=mock.mock.calls[6];expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent");
  expect(opts.headers["x-goog-api-key"]).toBe(config.key);expect(opts.redirect).toBe("error");
  const body=JSON.parse(opts.body);
  expect(body.contents[0].parts[0].text).toBe(input.fragment);expect(body.tools).toBeUndefined();expect(body.generationConfig).toEqual({maxOutputTokens:650,candidateCount:1});
  expect(mock.mock.calls.slice(0,6).some(c=>String(c[1].body).includes(input.fragment))).toBe(false);
 });
 it("Hydrogen uses exactly the reviewed selected endpoint, not other model lookups",async()=>{
  const hydrogen="gemini-4-hydrogen",chosen=parseFreeAiInput({model:hydrogen,task:"summary",publicOnly:true,fragment:"Publiczne ogłoszenie o budowie kanalizacji."},isGeminiFreeModel);
  const mock=fixtures().mockResolvedValueOnce(response(billing)).mockResolvedValueOnce(response(modelData(hydrogen))).mockResolvedValueOnce(response(billing)).mockResolvedValueOnce(response({modelVersion:hydrogen,candidates:[{finishReason:"STOP",content:{parts:[{text:"Budowa kanalizacji."}]}}]}));
  expect(await runGeminiFree(chosen,config,mock)).toMatchObject({returnedModel:hydrogen,costUsd:0});expect(mock).toHaveBeenCalledTimes(7);
  expect(mock.mock.calls.filter(c=>String(c[0]).includes("/models/")).map(c=>String(c[0]))).toEqual(["https://generativelanguage.googleapis.com/v1beta/models/"+hydrogen,"https://generativelanguage.googleapis.com/v1beta/models/"+hydrogen+":generateContent"]);
 });
 it("catalog no inference and no absent model",async()=>{
  const mock=fixtures().mockResolvedValueOnce(response(billing)).mockResolvedValueOnce(response(modelData(model))).mockResolvedValueOnce(response({},404)).mockResolvedValueOnce(response(modelData("gemini-4-hydrogen")));
  expect(await geminiFreeCatalog(config,mock)).toMatchObject([{id:model},{id:"gemini-4-hydrogen"}]);expect(mock).toHaveBeenCalledTimes(7);
 });
});
