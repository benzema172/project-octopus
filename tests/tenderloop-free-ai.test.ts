import {describe,it,expect,vi} from "vitest";
import {freeCatalog,parseFreeAiInput,runFreeAi,freeAiRequest} from "../lib/tenders/free-ai";
const id="vendor/free-model:free";
const model={id,name:"Free model",context_length:32000,architecture:{input_modalities:["text","image"],output_modalities:["text"]},pricing:{prompt:"0",completion:"0.0",request:"0",image:"0"}};
const publicInput={publicOnly:true,model:id,task:"formal",fragment:"Przebudowa publicznej ulicy, termin zgłoszenia."};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
describe("public-only free AI",()=>{
 it("selects only exact :free models with all price entries zero, no duplicate",()=>{
  expect(freeCatalog({data:[model,{...model,id:"vendor/paid"},{...model,id:"vendor/free-paid:free",pricing:{prompt:"0",completion:"0.0001"}},{...model,id:"vendor/unknown:free",pricing:{prompt:"0"}},{...model,id:"vendor/hidden:free",pricing:{prompt:"0",completion:"0",reasoning:"1"}}]})).toEqual([{id,name:"Free model",context:32000,vision:true,openWeight:false}]);
  expect(freeCatalog({data:[model,model]})).toEqual([]);
 });
 it("requires explicit consent and exact variant, task and limits",()=>{
  expect(parseFreeAiInput(publicInput).model).toBe(id);
  for(const bad of [{...publicInput,publicOnly:false},{...publicInput,model:"vendor/paid"},{...publicInput,model:"https://evil"}, {...publicInput,task:"__proto__"},{...publicInput,fragment:"a".repeat(5001)},{...publicInput,privateDocument:"do not send"}])expect(()=>parseFreeAiInput(bad)).toThrow();
 });
 it("runs one fixed provider, revalidates current price, never attaches private records or fallback",async()=>{
  const mocked=vi.fn().mockResolvedValueOnce(response({data:[model]})).mockResolvedValueOnce(response({model:id,usage:{cost:0},choices:[{message:{content:"Wynik"}}]}));
  const result=await runFreeAi(parseFreeAiInput(publicInput),"fake-server-key",mocked);
  expect(result).toMatchObject({answer:"Wynik",costUsd:0});
  expect(mocked).toHaveBeenCalledTimes(2);
  expect(mocked.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/models");
  const [url,opts]=mocked.mock.calls[1];expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");expect(opts.redirect).toBe("error");
  const body=JSON.parse(opts.body);expect(body.provider).toEqual({allow_fallbacks:false,max_price:{prompt:0,completion:0,request:0,image:0}});
  expect(body.model).toBe(id);expect(body.models).toBeUndefined();expect(body.plugins).toBeUndefined();expect(body.messages[1].content).toBe(publicInput.fragment);
  expect(freeAiRequest(parseFreeAiInput(publicInput)).max_tokens).toBe(650);
 });
 it("allows explicit 0 USD free router only if the selected result is a current free model",async()=>{
  const router={...model,id:"openrouter/free",name:"Free router"};
  const input=parseFreeAiInput({...publicInput,model:router.id});
  const good=vi.fn().mockResolvedValueOnce(response({data:[model,router]})).mockResolvedValueOnce(response({model:id,usage:{cost:0},choices:[{finish_reason:"length",message:{content:"Wynik"}}]}));
  await expect(runFreeAi(input,"key",good)).resolves.toMatchObject({requestedModel:router.id,returnedModel:id,truncated:true,costUsd:0});
  const bad=vi.fn().mockResolvedValueOnce(response({data:[model,router]})).mockResolvedValueOnce(response({model:"unknown/paid",usage:{cost:0},choices:[{message:{content:"Wynik"}}]}));
  await expect(runFreeAi(input,"key",bad)).rejects.toThrow("nieoczekiwany model");
 });
 it("halts when removed or paid instead of fallback",async()=>{
  const mocked=vi.fn().mockResolvedValueOnce(response({data:[{...model,pricing:{prompt:1,completion:0}}]}));
  await expect(runFreeAi(parseFreeAiInput(publicInput),"key",mocked)).rejects.toThrow("Model zniknął");
  expect(mocked).toHaveBeenCalledTimes(1);
 });
 it("rate limits, unexpected cost or model deny result; never retries",async()=>{
  for(const bad of [response({},429),response({model:id,usage:{cost:0.1},choices:[{message:{content:"x"}}]}),response({model:"other/model",usage:{cost:0},choices:[{message:{content:"x"}}]}),response({model:id,usage:{cost:0},choices:[{finish_reason:"content_filter",message:{content:"x"}}]})]){
    const mocked=vi.fn().mockResolvedValueOnce(response({data:[model]})).mockResolvedValueOnce(bad);
    await expect(runFreeAi(parseFreeAiInput(publicInput),"key",mocked)).rejects.toThrow();
    expect(mocked).toHaveBeenCalledTimes(2);
  }
 });
});
it("never displays a response echoing an inference key or flagged as BYOK",async()=>{
 const key="sk-or-v1-"+"x".repeat(64);
 for(const bad of [{model:id,usage:{cost:0},choices:[{message:{content:key}}]},{model:id,usage:{cost:0,is_byok:true},choices:[{message:{content:"x"}}]}]){
  const mock=vi.fn().mockResolvedValueOnce(response({data:[model]})).mockResolvedValueOnce(response(bad));
  await expect(runFreeAi(parseFreeAiInput(publicInput),key,mock)).rejects.toThrow();
 }
});
it("uses only current model advertised low/minimal reasoning, excludes reasoning output; router unchanged",async()=>{
 const configs=[{mandatory:false,supported_efforts:['none','low']},{mandatory:true,supported_efforts:['high','low','minimal']},{mandatory:true,supported_efforts:['high','low']},{mandatory:true,supported_efforts:['high']}];
 const controls=[{effort:'none',exclude:true},{effort:'minimal',exclude:true},{effort:'low',exclude:true},undefined];
 for(const [i,reasoning] of configs.entries()){
  const mock=vi.fn().mockResolvedValueOnce(response({data:[{...model,reasoning}]})).mockResolvedValueOnce(response({model:id,usage:{cost:0},choices:[{finish_reason:'stop',message:{content:'Wynik',reasoning:'NEVER_SHOW_INTERNAL'}}]}));
  const result=await runFreeAi(parseFreeAiInput(publicInput),'fake',mock);expect(result.answer).toBe('Wynik');expect(JSON.parse(mock.mock.calls[1][1].body).reasoning).toEqual(controls[i]);expect(mock).toHaveBeenCalledTimes(2);
 }
 expect(freeAiRequest(parseFreeAiInput({...publicInput,model:'openrouter/free'}),{effort:'low',exclude:true})).not.toHaveProperty('reasoning');
});
it("verified zero-cost empty completion carries only usage, no private reasoning and no retry",async()=>{
 const mock=vi.fn().mockResolvedValueOnce(response({data:[model]})).mockResolvedValueOnce(response({model:id,usage:{cost:0,prompt_tokens:40,completion_tokens:650,total_tokens:690},choices:[{finish_reason:'length',message:{content:null,reasoning:'NEVER_SHOW_INTERNAL'}}]}));
 await expect(runFreeAi(parseFreeAiInput(publicInput),'fake',mock)).rejects.toMatchObject({name:'Error',verifiedUsage:{input:40,output:650,total:690},exhausted:true,message:expect.stringContaining('bez zwrócenia tekstu')});expect(mock).toHaveBeenCalledTimes(2);
});
